import { FieldValue } from "firebase-admin/firestore";
import { onDocumentUpdated } from "firebase-functions/v2/firestore";
import { HttpsError, onCall } from "firebase-functions/v2/https";
import { logger } from "firebase-functions";
import { refundsCredit, type Booking, type CreditPackage, type FamilyMember, type Payment, type Session, type User } from "@fsp/shared";
import { membershipId, requireOrgAdmin, requireUid } from "./auth";
import { db, nowIso, REGION } from "./firebase";

/**
 * Org admin adds a household member (the account holder or one of their family)
 * to a session. With chargeCredit they pay one credit as if they booked it.
 */
export const adminAddToSession = onCall<{ sessionId: string; userId: string; memberId?: string; chargeCredit: boolean }>(
  { region: REGION },
  async (req) => {
    const uid = requireUid(req);
    const { sessionId, userId, memberId, chargeCredit } = req.data ?? {};
    if (typeof sessionId !== "string" || typeof userId !== "string") throw new HttpsError("invalid-argument", "sessionId and userId are required.");
    const sessionRef = db.doc(`sessions/${sessionId}`);
    const first = (await sessionRef.get()).data() as Session | undefined;
    if (!first) throw new HttpsError("not-found", "Session not found.");
    await requireOrgAdmin(first.orgId, uid);

    return db.runTransaction(async (tx) => {
      const session = (await tx.get(sessionRef)).data() as Session;
      if (session.status !== "scheduled") throw new HttpsError("failed-precondition", "This session is not open.");
      if (session.bookedCount >= session.capacity) throw new HttpsError("failed-precondition", "This session is full. Raise its capacity first.");
      if (!(await tx.get(db.doc(`memberships/${membershipId(session.orgId, userId)}`))).exists) {
        throw new HttpsError("failed-precondition", "That person is not a member of this organization.");
      }
      const holder = (await tx.get(db.doc(`users/${userId}`))).data() as User | undefined;
      const member = memberId ? ((await tx.get(db.doc(`users/${userId}/family/${memberId}`))).data() as FamilyMember | undefined) : undefined;
      if (memberId && !member) throw new HttpsError("not-found", "Family member not found.");

      const bookingId = `${sessionId}_${memberId ?? userId}`;
      const bookingRef = db.doc(`bookings/${bookingId}`);
      const existing = (await tx.get(bookingRef)).data() as Booking | undefined;
      if (existing?.status === "confirmed") throw new HttpsError("already-exists", "Already booked.");

      if (chargeCredit) {
        const ledger = await tx.get(db.collection("creditLedger").where("userId", "==", userId).where("orgId", "==", session.orgId));
        const balance = ledger.docs.reduce((n, d) => n + (d.get("amount") as number), 0);
        if (balance < 1) throw new HttpsError("failed-precondition", "They have no credits. Add them without a credit, or adjust their credits first.");
      }

      const at = nowIso();
      const booking: Booking = {
        id: bookingId,
        orgId: session.orgId,
        sessionId,
        userId,
        ...(memberId ? { memberId } : {}),
        displayName: member?.firstName ?? holder?.name ?? "Player",
        status: "confirmed",
        creditUsed: Boolean(chargeCredit),
        createdAt: at,
      };
      tx.set(bookingRef, booking);
      tx.update(sessionRef, { bookedCount: FieldValue.increment(1) });
      if (chargeCredit) {
        tx.create(db.collection("creditLedger").doc(), { userId, orgId: session.orgId, amount: -1, reason: "booking", bookingId, actorId: uid, createdAt: at });
      }
      tx.create(db.collection("auditLog").doc(), { actorId: uid, orgId: session.orgId, action: "add_to_session", target: bookingId, at });
      return { bookingId };
    });
  },
);

/** Org admin removes a booking at any time, optionally returning the credit. */
export const adminRemoveBooking = onCall<{ bookingId: string; refund: boolean }>({ region: REGION }, async (req) => {
  const uid = requireUid(req);
  const { bookingId, refund } = req.data ?? {};
  if (typeof bookingId !== "string") throw new HttpsError("invalid-argument", "bookingId is required.");
  const bookingRef = db.doc(`bookings/${bookingId}`);
  const first = (await bookingRef.get()).data() as Booking | undefined;
  if (!first) throw new HttpsError("not-found", "Booking not found.");
  await requireOrgAdmin(first.orgId, uid);

  return db.runTransaction(async (tx) => {
    const booking = (await tx.get(bookingRef)).data() as Booking;
    if (booking.status !== "confirmed") throw new HttpsError("failed-precondition", "Booking is already cancelled.");
    const at = nowIso();
    tx.update(bookingRef, { status: "cancelled", cancelledAt: at, cancelReason: "removed_by_admin" });
    tx.update(db.doc(`sessions/${booking.sessionId}`), { bookedCount: FieldValue.increment(-1) });
    if (refund && refundsCredit(booking)) {
      tx.create(db.collection("creditLedger").doc(), { userId: booking.userId, orgId: booking.orgId, amount: 1, reason: "refund", bookingId, actorId: uid, createdAt: at });
    }
    tx.create(db.collection("auditLog").doc(), { actorId: uid, orgId: booking.orgId, action: refund ? "remove_booking_refund" : "remove_booking", target: bookingId, at });
    return { ok: true };
  });
});

/**
 * When an admin cancels a session, every confirmed booking is cancelled and
 * credit bookings get their credit back. Each booking change sends its own push.
 */
export const onSessionCancelled = onDocumentUpdated({ document: "sessions/{sessionId}", region: REGION }, async (event) => {
  const before = event.data?.before.data() as Session | undefined;
  const after = event.data?.after.data() as Session | undefined;
  if (!before || !after || before.status === "cancelled" || after.status !== "cancelled") return;

  const sessionId = event.params.sessionId;
  const bookings = await db.collection("bookings").where("sessionId", "==", sessionId).where("status", "==", "confirmed").get();
  const at = nowIso();
  const writer = db.bulkWriter();
  for (const doc of bookings.docs) {
    const b = doc.data() as Booking;
    writer.update(doc.ref, { status: "cancelled", cancelledAt: at, cancelReason: "session_cancelled" });
    if (refundsCredit(b)) {
      writer.create(db.collection("creditLedger").doc(), { userId: b.userId, orgId: b.orgId, amount: 1, reason: "refund", bookingId: b.id, createdAt: at });
    }
  }
  writer.update(event.data!.after.ref, { bookedCount: 0 });
  await writer.close();
  logger.info("Session cancelled", { sessionId, bookings: bookings.size });
});

/**
 * Org admin resolves a Zeffy payment that needed review: "apply" grants the
 * pack's credits (or a given number); "dismiss" closes it, e.g. after a refund in Zeffy.
 */
export const resolvePayment = onCall<{ paymentId: string; action: "apply" | "dismiss"; credits?: number; note: string }>(
  { region: REGION },
  async (req) => {
    const uid = requireUid(req);
    const { paymentId, action, credits, note } = req.data ?? {};
    if (typeof paymentId !== "string" || (action !== "apply" && action !== "dismiss")) throw new HttpsError("invalid-argument", "paymentId and action are required.");
    if (typeof note !== "string" || note.trim().length < 3) throw new HttpsError("invalid-argument", "Add a short note.");
    const paymentRef = db.doc(`payments/${paymentId}`);
    const first = (await paymentRef.get()).data() as Payment | undefined;
    if (!first) throw new HttpsError("not-found", "Payment not found.");
    await requireOrgAdmin(first.orgId, uid);

    return db.runTransaction(async (tx) => {
      const payment = (await tx.get(paymentRef)).data() as Payment;
      if (payment.status !== "needs_review") throw new HttpsError("failed-precondition", "This payment is already resolved.");
      const at = nowIso();
      let grant = 0;
      if (action === "apply") {
        if (payment.kind !== "credit_pack") throw new HttpsError("failed-precondition", "Season payments: enrol the player from the session roster, then dismiss this payment.");
        const pack = payment.packageId ? ((await tx.get(db.doc(`creditPackages/${payment.packageId}`))).data() as CreditPackage | undefined) : undefined;
        grant = Number.isInteger(credits) && credits! > 0 ? credits! : pack?.credits ?? 0;
        if (grant <= 0 || grant > 100) throw new HttpsError("invalid-argument", "Enter how many credits to give (1 to 100).");
        tx.create(db.collection("creditLedger").doc(), { userId: payment.userId, orgId: payment.orgId, amount: grant, reason: "purchase", paymentId, actorId: uid, note: note.trim(), createdAt: at });
      }
      tx.update(paymentRef, { status: action === "apply" ? "applied" : "dismissed", resolvedBy: uid, resolvedAt: at, resolutionNote: note.trim() });
      tx.create(db.collection("auditLog").doc(), { actorId: uid, orgId: payment.orgId, action: `payment_${action}`, target: `${paymentId}:${grant}`, at });
      return { ok: true, credits: grant };
    });
  },
);

