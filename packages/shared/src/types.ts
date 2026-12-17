// Firestore data model shared by the mobile app, admin web and Cloud Functions.
// Timestamps are ISO-8601 strings in this layer; Firestore Timestamps are
// converted at the edges.

export type Role = "player" | "admin" | "staff";
export type OrgStatus = "pending" | "active" | "suspended";
export type FamilyRelation = "spouse" | "child" | "other";
export type SessionType = "dropin" | "training";
export type SessionStatus = "scheduled" | "cancelled" | "completed";
export type BookingStatus = "confirmed" | "cancelled";
export type LedgerReason = "purchase" | "booking" | "refund" | "admin_adjust";
/** "unknown" = no usable player reference; an org admin reviews it. */
export type PaymentKind = "credit_pack" | "season" | "donation" | "unknown";

/**
 * users/{userId} — the account holder. One account holder manages the whole
 * family: they pay, hold the credits and book for any family member.
 */
export interface User {
  id: string;
  firstName: string;
  lastName: string;
  /** "First Last", kept in sync for rosters and admin lists. */
  name: string;
  email?: string;
  phone?: string;
  isPlatformAdmin?: boolean;
  pushTokens?: string[];
  createdAt: string;
}

/**
 * users/{userId}/family/{memberId} — a spouse, child or other dependant managed
 * by the account holder. Children keep minimal data: first name and birth year.
 */
export interface FamilyMember {
  id: string;
  accountHolderId: string;
  relation: FamilyRelation;
  firstName: string;
  lastName?: string;
  /** Required for children; drives the under-13 consent rule. */
  birthYear?: number;
  /** When the account holder confirmed guardian consent (children under 13). */
  guardianConsentAt?: string;
  createdAt: string;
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
  /** Account that registered the org; becomes its first admin. */
  createdBy: string;
  createdAt: string;
  approvedAt?: string;
}

/**
 * memberships/{orgId}_{userId} — one per household: the account holder's
 * membership covers every family member.
 */
export interface Membership {
  id: string;
  orgId: string;
  userId: string;
  /** Account holder's name, copied at join time for admin lists. */
  displayName: string;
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

/** bookings/{sessionId}_{userId or memberId} */
export interface Booking {
  id: string;
  orgId: string;
  sessionId: string;
  userId: string; // the account holder, who pays
  memberId?: string; // family member attending, when not the account holder
  displayName: string; // shown on the read-only roster
  status: BookingStatus;
  viaSeasonEnrolment?: string; // enrolment id when booked by a season
  /** false when an admin added the player without using a credit */
  creditUsed?: boolean;
  /** why it was cancelled, when not by the player */
  cancelReason?: "session_cancelled" | "removed_by_admin";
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
  memberId?: string;
  paymentId: string;
  createdAt: string;
}

/** payments/zeffy_{zeffyPaymentId} — created only by Cloud Functions after reading the payment from Zeffy's API. */
export interface Payment {
  id: string;
  orgId: string;
  userId: string;
  kind: PaymentKind;
  packageId?: string;
  seriesId?: string;
  memberId?: string;
  amountCad: number;
  provider: "zeffy";
  providerPaymentId: string;
  providerCampaignId?: string;
  /** When the player paid, per Zeffy. */
  paidAt?: string;
  /** Zeffy shows a refund on this payment. Credits are not removed automatically. */
  refundedInZeffy?: boolean;
  refundedSeenAt?: string;
  /** needs_review = amount or item did not match; an org admin must resolve it. */
  status: "applied" | "needs_review" | "dismissed";
  reviewReason?: string;
  resolvedBy?: string;
  resolvedAt?: string;
  resolutionNote?: string;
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
