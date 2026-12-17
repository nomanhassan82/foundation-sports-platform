import { FieldValue } from "firebase-admin/firestore";
import { HttpsError, onCall } from "firebase-functions/v2/https";
import { canCancel, checkBooking, refundCents, toCents, type Booking, type FamilyMember, type Organization, type Session, type SessionSeries, type User } from "@fsp/shared";
import { membershipId, requireUid } from "./auth";
import { db, nowIso, REGION } from "./firebase";
import { walletBalanceTx } from "./wallet";

const MESSAGES: Record<string, string> = {
  session_not_open: "This session is not open for booking.",
  session_started: "This session has already started.",
  already_booked: "You're already booked for this session.",
  full: "This session is full.",
  low_balance: "Your wallet doesn't have enough for this session. Top up first.",
};

/**
 * Books one drop-in session for the account holder or a family member, paid
 * from the household's wallet at the series' drop-in price. Capacity, balance
 * and the ledger change in one transaction.
 */
export const bookSession = onCall<{ sessionId: string; memberId?: string }>({ region: REGION }, async (req) => {
  const uid = requireUid(req);
  const { sessionId, memberId } = req.data ?? {};
  if (typeof sessionId !== "string") throw new HttpsError("invalid-argument", "sessionId is required.");

  return db.runTransaction(async (tx) => {
    const sessionRef = db.doc(`sessions/${sessionId}`);
    const sessionSnap = await tx.get(sessionRef);
    if (!sessionSnap.exists) throw new HttpsError("not-found", "Session not found.");
    const session = sessionSnap.data() as Session;
    if (session.type !== "dropin") throw new HttpsError("failed-precondition", "Training sessions are booked by season enrolment.");

    const memberSnap = await tx.get(db.doc(`memberships/${membershipId(session.orgId, uid)}`));
    if (!memberSnap.exists) throw new HttpsError("permission-denied", "Join this organization first.");

    const series = (await tx.get(db.doc(`sessionSeries/${session.seriesId}`))).data() as SessionSeries | undefined;
    if (typeof series?.dropInPriceCad !== "number" || series.dropInPriceCad < 0) {
      throw new HttpsError("failed-precondition", "This session has no price yet. Ask the organization.");
    }
    const priceCents = toCents(series.dropInPriceCad);

    let displayName: string;
    if (memberId) {
      const familySnap = await tx.get(db.doc(`users/${uid}/family/${memberId}`));
      if (!familySnap.exists) throw new HttpsError("not-found", "Family member not found.");
      displayName = (familySnap.data() as FamilyMember).firstName;
    } else {
      const userSnap = await tx.get(db.doc(`users/${uid}`));
      displayName = (userSnap.data() as User | undefined)?.name ?? "Player";
    }

    const bookingId = `${sessionId}_${memberId ?? uid}`;
    const bookingRef = db.doc(`bookings/${bookingId}`);
    const existing = await tx.get(bookingRef);
    const alreadyBooked = existing.exists && (existing.data() as Booking).status === "confirmed";

    const balanceCents = await walletBalanceTx(tx, uid, session.orgId);
    const check = checkBooking({ session, balanceCents, priceCents, alreadyBooked, now: new Date() });
    if (!check.ok) throw new HttpsError("failed-precondition", MESSAGES[check.reason], { reason: check.reason });

    const createdAt = nowIso();
    const booking: Booking = {
      id: bookingId,
      orgId: session.orgId,
      sessionId,
      userId: uid,
      ...(memberId ? { memberId } : {}),
      displayName,
      status: "confirmed",
      paidCents: priceCents,
      createdAt,
    };
    tx.set(bookingRef, booking);
    tx.update(sessionRef, { bookedCount: FieldValue.increment(1) });
    if (priceCents > 0) {
      tx.create(db.collection("creditLedger").doc(), {
        userId: uid,
        orgId: session.orgId,
        amountCents: -priceCents,
        reason: "booking",
        bookingId,
        createdAt,
      });
    }
    return { bookingId, balanceCents: balanceCents - priceCents };
  });
});

/** Cancels a booking. A drop-in cancelled before the org's window gets its price back in the wallet. */
export const cancelBooking = onCall<{ bookingId: string }>({ region: REGION }, async (req) => {
  const uid = requireUid(req);
  const { bookingId } = req.data ?? {};
  if (typeof bookingId !== "string") throw new HttpsError("invalid-argument", "bookingId is required.");

  return db.runTransaction(async (tx) => {
    const bookingRef = db.doc(`bookings/${bookingId}`);
    const snap = await tx.get(bookingRef);
    if (!snap.exists) throw new HttpsError("not-found", "Booking not found.");
    const booking = snap.data() as Booking;
    if (booking.userId !== uid) throw new HttpsError("permission-denied", "Not your booking.");
    if (booking.status !== "confirmed") throw new HttpsError("failed-precondition", "Booking is already cancelled.");

    const sessionRef = db.doc(`sessions/${booking.sessionId}`);
    const session = (await tx.get(sessionRef)).data() as Session;
    const org = (await tx.get(db.doc(`organizations/${booking.orgId}`))).data() as Organization;
    if (!canCancel(session.startsAt, new Date(), org.cancelWindowHours)) {
      throw new HttpsError("failed-precondition", `Cancellations close ${org.cancelWindowHours}h before the session.`);
    }

    const at = nowIso();
    tx.update(bookingRef, { status: "cancelled", cancelledAt: at });
    tx.update(sessionRef, { bookedCount: FieldValue.increment(-1) });
    const back = refundCents(booking);
    if (back > 0) {
      tx.create(db.collection("creditLedger").doc(), {
        userId: uid,
        orgId: booking.orgId,
        amountCents: back,
        reason: "refund",
        bookingId,
        createdAt: at,
      });
    }
    return { ok: true, refundedCents: back };
  });
});
