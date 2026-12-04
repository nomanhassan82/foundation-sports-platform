// Pure business rules. No Firebase imports, so they run (and are tested)
// anywhere: Cloud Functions, admin web and mobile app.

import type { CreditLedgerEntry, Session } from "./types";

export const DEFAULT_CANCEL_WINDOW_HOURS = 24;

/** Credit balance for one user in one org: the sum of their ledger entries. */
export function balanceOf(
  entries: Pick<CreditLedgerEntry, "userId" | "orgId" | "amount">[],
  userId: string,
  orgId: string,
): number {
  return entries
    .filter((e) => e.userId === userId && e.orgId === orgId)
    .reduce((sum, e) => sum + e.amount, 0);
}

export type BookingCheck =
  | { ok: true }
  | { ok: false; reason: "session_not_open" | "session_started" | "full" | "no_credits" | "already_booked" };

/** Can a drop-in session be booked with one credit right now? */
export function checkBooking(params: {
  session: Pick<Session, "status" | "startsAt" | "capacity" | "bookedCount">;
  balance: number;
  alreadyBooked: boolean;
  now: Date;
}): BookingCheck {
  const { session, balance, alreadyBooked, now } = params;
  if (session.status !== "scheduled") return { ok: false, reason: "session_not_open" };
  if (new Date(session.startsAt).getTime() <= now.getTime()) return { ok: false, reason: "session_started" };
  if (alreadyBooked) return { ok: false, reason: "already_booked" };
  if (session.bookedCount >= session.capacity) return { ok: false, reason: "full" };
  if (balance < 1) return { ok: false, reason: "no_credits" };
  return { ok: true };
}

/** A player may cancel (and get the credit back) only before the window closes. */
export function canCancel(startsAt: string, now: Date, windowHours = DEFAULT_CANCEL_WINDOW_HOURS): boolean {
  const msBefore = new Date(startsAt).getTime() - now.getTime();
  return msBefore > windowHours * 60 * 60 * 1000;
}

/**
 * The Zeffy form carries a player reference so a payment can be matched to
 * the right player and purchase. Format: "<userId>:<orgId>:<kind>:<itemId>[:<kidId>]"
 * where kind is "pack" (itemId = creditPackage id) or "season" (itemId = series id).
 */
export interface PlayerReference {
  userId: string;
  orgId: string;
  kind: "pack" | "season";
  itemId: string;
  kidId?: string;
}

const ID = /^[A-Za-z0-9_-]{1,128}$/;

export function encodePlayerReference(ref: PlayerReference): string {
  const parts = [ref.userId, ref.orgId, ref.kind, ref.itemId];
  if (ref.kidId) parts.push(ref.kidId);
  return parts.join(":");
}

export function parsePlayerReference(raw: string | undefined | null): PlayerReference | null {
  if (!raw) return null;
  const parts = raw.trim().split(":");
  if (parts.length < 4 || parts.length > 5) return null;
  const [userId, orgId, kind, itemId, kidId] = parts;
  if (kind !== "pack" && kind !== "season") return null;
  if (![userId, orgId, itemId].every((p) => ID.test(p))) return null;
  if (kidId !== undefined && !ID.test(kidId)) return null;
  return { userId, orgId, kind, itemId, ...(kidId ? { kidId } : {}) };
}
