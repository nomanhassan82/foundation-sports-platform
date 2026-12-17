// Pure business rules. No Firebase imports, so they run (and are tested)
// anywhere: Cloud Functions, admin web and mobile app.

import type { CreditLedgerEntry, Session } from "./types";

export const DEFAULT_CANCEL_WINDOW_HOURS = 24;

/** Dollars to whole cents. */
export const toCents = (cad: number): number => Math.round(cad * 100);

/** Cents as "$70" or "$13.50". */
export function formatCents(cents: number): string {
  const sign = cents < 0 ? "-" : "";
  const abs = Math.abs(cents);
  return `${sign}$${abs % 100 === 0 ? abs / 100 : (abs / 100).toFixed(2)}`;
}

/** Wallet balance in cents for one household in one org. Old credit entries (no amountCents) count as 0. */
export function balanceOf(
  entries: Pick<CreditLedgerEntry, "userId" | "orgId" | "amountCents">[],
  userId: string,
  orgId: string,
): number {
  return entries
    .filter((e) => e.userId === userId && e.orgId === orgId)
    .reduce((sum, e) => sum + (typeof e.amountCents === "number" ? e.amountCents : 0), 0);
}

export type BookingCheck =
  | { ok: true }
  | { ok: false; reason: "session_not_open" | "session_started" | "full" | "low_balance" | "already_booked" };

/** Can a drop-in session be booked from the wallet right now? Amounts in cents. */
export function checkBooking(params: {
  session: Pick<Session, "status" | "startsAt" | "capacity" | "bookedCount">;
  balanceCents: number;
  priceCents: number;
  alreadyBooked: boolean;
  now: Date;
}): BookingCheck {
  const { session, balanceCents, priceCents, alreadyBooked, now } = params;
  if (session.status !== "scheduled") return { ok: false, reason: "session_not_open" };
  if (new Date(session.startsAt).getTime() <= now.getTime()) return { ok: false, reason: "session_started" };
  if (alreadyBooked) return { ok: false, reason: "already_booked" };
  if (session.bookedCount >= session.capacity) return { ok: false, reason: "full" };
  if (balanceCents < priceCents) return { ok: false, reason: "low_balance" };
  return { ok: true };
}

/** A player may cancel (and get the credit back) only before the window closes. */
export function canCancel(startsAt: string, now: Date, windowHours = DEFAULT_CANCEL_WINDOW_HOURS): boolean {
  const msBefore = new Date(startsAt).getTime() - now.getTime();
  return msBefore > windowHours * 60 * 60 * 1000;
}

/**
 * The Zeffy form carries a player reference so a payment can be matched to
 * the right player and purchase. Format: "<userId>:<orgId>:<kind>:<itemId>[:<memberId>]"
 * where kind is "topup" (itemId = top-up amount in cents, e.g. "7000") or
 * "donation" (itemId = any label, e.g. "general"). "pack" and "season" are
 * retired Zeffy items: they still parse, so such a payment goes to review.
 */
export interface PlayerReference {
  userId: string;
  orgId: string;
  kind: "topup" | "pack" | "season" | "donation";
  itemId: string;
  memberId?: string;
}

const ID = /^[A-Za-z0-9_-]{1,128}$/;

export function encodePlayerReference(ref: PlayerReference): string {
  const parts = [ref.userId, ref.orgId, ref.kind, ref.itemId];
  if (ref.memberId) parts.push(ref.memberId);
  return parts.join(":");
}

export function parsePlayerReference(raw: string | undefined | null): PlayerReference | null {
  if (!raw) return null;
  const parts = raw.trim().split(":");
  if (parts.length < 4 || parts.length > 5) return null;
  const [userId, orgId, kind, itemId, memberId] = parts;
  if (kind !== "topup" && kind !== "pack" && kind !== "season" && kind !== "donation") return null;
  if (![userId, orgId, itemId].every((p) => ID.test(p))) return null;
  if (memberId !== undefined && !ID.test(memberId)) return null;
  return { userId, orgId, kind, itemId, ...(memberId ? { memberId } : {}) };
}

/** Age in years at the start of `year`'s birthday, from a birth year only. */
export function ageInYear(birthYear: number, year: number): number {
  return year - birthYear;
}

export type FamilyMemberCheck = { ok: true } | { ok: false; reason: string };

/**
 * Validates a family member before saving. Children need a birth year, and a
 * child who may be under 13 needs the account holder's guardian consent.
 */
export function checkFamilyMember(
  m: { relation: string; firstName: string; birthYear?: number; guardianConsentAt?: string },
  now: Date,
): FamilyMemberCheck {
  if (!["spouse", "child", "other"].includes(m.relation)) return { ok: false, reason: "Choose spouse, child or other." };
  if (!m.firstName.trim()) return { ok: false, reason: "First name is required." };
  if (m.firstName.trim().length > 50) return { ok: false, reason: "First name is too long." };
  const year = now.getUTCFullYear();
  if (m.birthYear !== undefined && (!Number.isInteger(m.birthYear) || m.birthYear < year - 110 || m.birthYear > year)) {
    return { ok: false, reason: "Enter a valid birth year." };
  }
  if (m.relation === "child") {
    if (m.birthYear === undefined) return { ok: false, reason: "A child's birth year is required." };
    // With only a birth year, someone turning 13 this year may still be 12.
    if (ageInYear(m.birthYear, year) <= 13 && !m.guardianConsentAt) {
      return { ok: false, reason: "Confirm you are the parent or guardian and consent for this child." };
    }
  }
  return { ok: true };
}

/** URL-safe id for a new organization from its name. */
export function orgSlug(name: string): string {
  return name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40);
}

/**
 * Cents to put back in the wallet when this booking is cancelled: what it
 * paid. Season classes are paid once for the season, so 0; an org admin
 * refunds a season with a wallet adjustment.
 */
export function refundCents(b: { viaSeasonEnrolment?: string; paidCents?: number }): number {
  if (b.viaSeasonEnrolment) return 0;
  return typeof b.paidCents === "number" && b.paidCents > 0 ? b.paidCents : 0;
}

export interface WeekSummary {
  sessions: number;
  cancelled: number;
  booked: number;
  capacity: number;
  /** booked / capacity over sessions that were not cancelled, 0..1 */
  fillRate: number;
}

/** Totals for the dashboard over the given sessions. */
export function summarizeSessions(sessions: { status: string; bookedCount: number; capacity: number }[]): WeekSummary {
  const live = sessions.filter((s) => s.status !== "cancelled");
  const booked = live.reduce((n, s) => n + s.bookedCount, 0);
  const capacity = live.reduce((n, s) => n + s.capacity, 0);
  return {
    sessions: live.length,
    cancelled: sessions.length - live.length,
    booked,
    capacity,
    fillRate: capacity === 0 ? 0 : booked / capacity,
  };
}

/**
 * Kids training seasons a player can still pay for: training series with a
 * season price and an end date that hasn't passed (dates in YYYY-MM-DD),
 * soonest first.
 */
export function openSeasons<T extends { type: string; seasonPriceCad?: number; startsOn: string; endsOn?: string }>(series: T[], now: Date): T[] {
  const today = now.toISOString().slice(0, 10);
  return series
    .filter((s) => s.type === "training" && typeof s.seasonPriceCad === "number" && s.seasonPriceCad > 0 && !!s.endsOn && s.endsOn >= today)
    .sort((a, b) => a.startsOn.localeCompare(b.startsOn));
}
