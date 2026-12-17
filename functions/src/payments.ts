import { timingSafeEqual } from "node:crypto";
import { logger } from "firebase-functions";
import { defineSecret } from "firebase-functions/params";
import { onRequest } from "firebase-functions/v2/https";
import type { Booking, CreditPackage, FamilyMember, Payment, Session, SessionSeries, User } from "@fsp/shared";
import { parseZeffyWebhook } from "./domain/zeffy";
import { db, nowIso, REGION } from "./firebase";

/**
 * Shared secret appended to the webhook URL configured in Zeffy
 * (…/zeffyWebhook?token=<secret>). Set it with:
 *   firebase functions:secrets:set ZEFFY_WEBHOOK_TOKEN
 */
const ZEFFY_WEBHOOK_TOKEN = defineSecret("ZEFFY_WEBHOOK_TOKEN");

function tokenMatches(given: unknown, expected: string): boolean {
  if (typeof given !== "string") return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Receives Zeffy's `payment.completed` webhook and applies it:
 * a credit pack adds credits to the ledger; a season enrols the player (or a family member)
 * in every upcoming class of that training series.
 * Idempotent: the Zeffy payment id is the document id, so retries do nothing.
 */
export const zeffyWebhook = onRequest({ region: REGION, secrets: [ZEFFY_WEBHOOK_TOKEN] }, async (req, res) => {
  if (req.method !== "POST") {
    res.status(405).send("Method not allowed");
    return;
  }
  if (!tokenMatches(req.query.token, ZEFFY_WEBHOOK_TOKEN.value())) {
    res.status(401).send("Unauthorized");
    return;
  }

  const parsed = parseZeffyWebhook(req.body);
  if (!parsed.ok) {
    // 2xx so Zeffy does not retry something we will never be able to apply.
    logger.warn("Zeffy webhook not applied", { reason: parsed.reason });
    res.status(200).json({ applied: false, reason: parsed.reason });
    return;
  }
  const { providerPaymentId, amountCad, reference } = parsed.payment;
  const { userId, orgId, kind, itemId, memberId } = reference;

  await db.runTransaction(async (tx) => {
    const paymentRef = db.doc(`payments/zeffy_${providerPaymentId}`);
    if ((await tx.get(paymentRef)).exists) return; // already applied

    const at = nowIso();
    const base = {
      id: paymentRef.id,
      orgId,
      userId,
      amountCad,
      provider: "zeffy" as const,
      providerPaymentId,
      createdAt: at,
      ...(memberId ? { memberId } : {}),
    };

    if (kind === "pack") {
      const pack = (await tx.get(db.doc(`creditPackages/${itemId}`))).data() as CreditPackage | undefined;
      const valid = pack && pack.orgId === orgId && pack.priceCad === amountCad;
      const payment: Payment = {
        ...base,
        kind: "credit_pack",
        packageId: itemId,
        status: valid ? "applied" : "needs_review",
        ...(valid ? {} : { reviewReason: pack ? "amount_mismatch" : "unknown_package" }),
      };
      tx.set(paymentRef, payment);
      if (valid) {
        tx.create(db.collection("creditLedger").doc(), {
          userId,
          orgId,
          amount: pack.credits,
          reason: "purchase",
          paymentId: paymentRef.id,
          createdAt: at,
        });
      }
      return;
    }

    // Season enrolment
    const series = (await tx.get(db.doc(`sessionSeries/${itemId}`))).data() as SessionSeries | undefined;
    const member = memberId ? ((await tx.get(db.doc(`users/${userId}/family/${memberId}`))).data() as FamilyMember | undefined) : undefined;
    const holder = (await tx.get(db.doc(`users/${userId}`))).data() as User | undefined;
    const upcoming = series
      ? await tx.get(db.collection("sessions").where("seriesId", "==", itemId).where("startsAt", ">", at))
      : null;
    const valid = series && series.orgId === orgId && series.type === "training" && series.seasonPriceCad === amountCad && (!memberId || member);

    const payment: Payment = {
      ...base,
      kind: "season",
      seriesId: itemId,
      status: valid ? "applied" : "needs_review",
      ...(valid ? {} : { reviewReason: series ? "amount_or_item_mismatch" : "unknown_series" }),
    };
    tx.set(paymentRef, payment);
    if (!valid || !upcoming) return;

    const enrolmentRef = db.collection("seasonEnrolments").doc();
    tx.create(enrolmentRef, {
      id: enrolmentRef.id,
      orgId,
      seriesId: itemId,
      userId,
      ...(memberId ? { memberId } : {}),
      paymentId: paymentRef.id,
      createdAt: at,
    });
    const displayName = member?.firstName ?? holder?.name ?? "Player";
    for (const doc of upcoming.docs) {
      const session = doc.data() as Session;
      const bookingId = `${doc.id}_${memberId ?? userId}`;
      const booking: Booking = {
        id: bookingId,
        orgId,
        sessionId: doc.id,
        userId,
        ...(memberId ? { memberId } : {}),
        displayName,
        status: "confirmed",
        viaSeasonEnrolment: enrolmentRef.id,
        createdAt: at,
      };
      tx.set(db.doc(`bookings/${bookingId}`), booking);
      tx.update(doc.ref, { bookedCount: session.bookedCount + 1 });
    }
  });

  res.status(200).json({ applied: true });
});
