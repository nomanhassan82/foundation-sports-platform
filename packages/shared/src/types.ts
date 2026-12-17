// Firestore data model shared by the mobile app, admin web and Cloud Functions.
// Timestamps are ISO-8601 strings in this layer; Firestore Timestamps are
// converted at the edges.

export type Role = "player" | "admin" | "staff";
export type OrgStatus = "pending" | "active" | "suspended";
export type SessionType = "dropin" | "training";
export type SessionStatus = "scheduled" | "cancelled" | "completed";
export type BookingStatus = "confirmed" | "cancelled";
export type LedgerReason = "purchase" | "booking" | "refund" | "admin_adjust";
export type PaymentKind = "credit_pack" | "season";

/** users/{userId} */
export interface User {
  id: string;
  phone: string;
  name: string;
  email?: string;
  isPlatformAdmin?: boolean;
  pushTokens?: string[];
  createdAt: string;
}

/** users/{userId}/kids/{kidId} — minimal data only (first name, birth year). */
export interface KidProfile {
  id: string;
  guardianUserId: string;
  firstName: string;
  birthYear: number;
  guardianConsentAt: string;
}

/** organizations/{orgId} */
export interface Organization {
  id: string;
  name: string;
  logoUrl?: string;
  sports: string[];
  city: string;
  cancelWindowHours: number; // 24 by default
  zeffyFormUrl?: string;
  status: OrgStatus;
  createdAt: string;
}

/** memberships/{orgId}_{userId} */
export interface Membership {
  id: string;
  orgId: string;
  userId: string;
  role: Role;
  joinedAt: string;
}

/** sessionSeries/{seriesId} — a recurring drop-in or a kids training season. */
export interface SessionSeries {
  id: string;
  orgId: string;
  type: SessionType;
  sport: string;
  title: string;
  weekdays: number[]; // 0 = Sunday
  startTime: string; // "18:00", America/Edmonton
  durationMinutes: number;
  capacity: number;
  startsOn: string; // YYYY-MM-DD
  endsOn?: string; // required for training seasons
  seasonPriceCad?: number; // training seasons only; set per sport by the org admin
}

/** sessions/{sessionId} — one occurrence of a series. */
export interface Session {
  id: string;
  orgId: string;
  seriesId: string;
  type: SessionType;
  sport: string;
  title: string;
  startsAt: string;
  capacity: number;
  bookedCount: number;
  status: SessionStatus;
}

/** bookings/{sessionId}_{userId or kidId} */
export interface Booking {
  id: string;
  orgId: string;
  sessionId: string;
  userId: string; // the account holder (guardian for kids)
  kidId?: string;
  displayName: string; // shown on the read-only roster
  status: BookingStatus;
  viaSeasonEnrolment?: string; // enrolment id when booked by a season
  createdAt: string;
  cancelledAt?: string;
}

/** creditLedger/{entryId} — balance = sum(amount) per user per org. */
export interface CreditLedgerEntry {
  id: string;
  userId: string;
  orgId: string;
  amount: number; // +5, +10, -1, +1 ...
  reason: LedgerReason;
  bookingId?: string;
  paymentId?: string;
  actorId?: string; // admin who made an adjustment
  note?: string;
  createdAt: string;
}

/** creditPackages/{packageId} */
export interface CreditPackage {
  id: string;
  orgId: string;
  name: string;
  credits: number;
  priceCad: number;
}

/** seasonEnrolments/{enrolmentId} */
export interface SeasonEnrolment {
  id: string;
  orgId: string;
  seriesId: string;
  userId: string;
  kidId?: string;
  paymentId: string;
  createdAt: string;
}

/** payments/{zeffyPaymentId} — created only by the Zeffy webhook. */
export interface Payment {
  id: string;
  orgId: string;
  userId: string;
  kind: PaymentKind;
  packageId?: string;
  seriesId?: string;
  kidId?: string;
  amountCad: number;
  provider: "zeffy";
  providerPaymentId: string;
  /** needs_review = amount or item did not match; an org admin must resolve it. */
  status: "applied" | "needs_review";
  reviewReason?: string;
  createdAt: string;
}

/** sponsors/{sponsorId} */
export interface Sponsor {
  id: string;
  orgId: string;
  name: string;
  logoUrl?: string;
  active: boolean;
}

export type PlacementSlot = "home" | "org_page" | "session_card" | "confirmation";

/** sponsorPlacements/{placementId} */
export interface SponsorPlacement {
  id: string;
  orgId: string;
  sponsorId: string;
  slot: PlacementSlot;
  imageUrl: string;
  linkUrl?: string;
  startsOn: string;
  endsOn: string;
  kidSafe: boolean;
}

/** auditLog/{entryId} */
export interface AuditLogEntry {
  id: string;
  actorId: string;
  orgId: string;
  action: string;
  target: string;
  at: string;
}
