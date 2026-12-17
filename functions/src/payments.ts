import { logger } from "firebase-functions";
import { defineSecret } from "firebase-functions/params";
import { onRequest } from "firebase-functions/v2/https";
import { onSchedule } from "firebase-functions/v2/scheduler";
import type { PlayerReference } from "@fsp/shared";
import type { Booking, CreditPackage, FamilyMember, Payment, Session, SessionSeries, User } from "@fsp/shared";
import { describeShape, parseZeffyEvent, readZeffyPayment, verifyZeffySignature, type ZeffyPayment } from "./domain/zeffy";
import { db, nowIso, REGION } from "./firebase";
import { getZeffyPayment, listRecentZeffyPayments } from "./zeffyClient";

/**
 * Both live in Google Secret Manager, one value per environment (staging and
 * production projects each have their own). Never in the app or the repo.
 *   ZEFFY_API_KEY         Zeffy > Settings > Integrations > API
 *   ZEFFY_WEBHOOK_SECRET  Zeffy > Settings > Integrations > Webhook (signing secret, whsec_...)
 */
const ZEFFY_API_KEY = defineSecret("ZEFFY_API_KEY");
const ZEFFY_WEBHOOK_SECRET = defineSecret("ZEFFY_WEBHOOK_SECRET");

/** How far back the safety-net sync looks for payments the webhook missed. */
const RECONCILE_LOOKBACK_DAYS = 2;

export type ApplyOutcome = "applied" | "needs_review" | "already_recorded" | "refund_flagged" | "not_succeeded" | "no_org";

/** The org that owns the connected Zeffy account (set by the seed script). */
async function zeffyOrgId(): Promise<string | null> {
  const cfg = (await db.doc("platformConfig/zeffy").get()).data() as { orgId?: string } | undefined;
  return cfg?.orgId ?? null;
}

const sameId = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/**
 * Zeffy lowercases form answers, but Firebase ids are case-sensitive. Finds the
 * real ids for a lowercased reference: the user among the org's members, the
 * family member among the holder's family, the pack or series among the org's.
 * Ids that already exist as given are kept.
 */
export async function resolveReferenceCase(ref: PlayerReference): Promise<PlayerReference> {
  let orgId = ref.orgId;
  if (!(await db.doc(`organizations/${orgId}`).get()).exists) {
    const orgs = await db.collection("organizations").select().get();
    orgId = orgs.docs.find((d) => sameId(d.id, orgId))?.id ?? orgId;
  }
  let userId = ref.userId;
  if (!(await db.doc(`users/${userId}`).get()).exists) {
    const members = await db.collection("memberships").where("orgId", "==", orgId).select("userId").get();
    userId = members.docs.map((d) => d.get("userId") as string).find((id) => typeof id === "string" && sameId(id, userId)) ?? userId;
  }
  let memberId = ref.memberId;
  if (memberId && !(await db.doc(`users/${userId}/family/${memberId}`).get()).exists) {
    const family = await db.collection(`users/${userId}/family`).select().get();
    memberId = family.docs.find((d) => sameId(d.id, memberId!))?.id ?? memberId;
  }
  let itemId = ref.itemId;
  const coll = ref.kind === "pack" ? "creditPackages" : ref.kind === "season" ? "sessionSeries" : null;
  if (coll && !(await db.doc(`${coll}/${itemId}`).get()).exists) {
    const items = await db.collection(coll).where("orgId", "==", orgId).select().get();
    itemId = items.docs.find((d) => sameId(d.id, itemId))?.id ?? itemId;
  }
  return { ...ref, orgId, userId, itemId, ...(memberId ? { memberId } : {}) };
}

/**
 * Records one payment read from Zeffy's API and applies it: a credit pack adds
 * credits to the account holder's ledger; a season enrols the player or family
 * member in every upcoming class of that training series; a donation is recorded.
 * Anything that doesn't match exactly waits for an org admin as "needs review".
 * Idempotent: the Zeffy payment id is the document id.
 */
export async function applyZeffyPayment(zp: ZeffyPayment, accountOrgId: string | null): Promise<ApplyOutcome> {
  const paymentRef = db.doc(`payments/zeffy_${zp.id}`);
  const ref = zp.reference ? await resolveReferenceCase(zp.reference) : null;
  return db.runTransaction(async (tx): Promise<ApplyOutcome> => {
    const existing = await tx.get(paymentRef);
    const prev = existing.exists ? (existing.data() as Payment) : undefined;
    // An unresolved review is looked at again, e.g. after a player joins or a parser fix.
    const retry = prev?.status === "needs_review" && !prev.resolvedBy;
    if (prev && !retry) {
      if (zp.refunded && !prev.refundedInZeffy) {
        tx.update(paymentRef, { refundedInZeffy: true, refundedSeenAt: nowIso() });
        tx.create(db.collection("auditLog").doc(), { actorId: "zeffy", orgId: prev.orgId, action: "payment_refunded_in_zeffy", target: paymentRef.id, at: nowIso() });
        return "refund_flagged";
      }
      return "already_recorded";
    }
    if (zp.status !== "succeeded") return "not_succeeded";

    const at = nowIso();
    const orgId = ref?.orgId ?? accountOrgId;
    if (!orgId) return "no_org";

    const base = {
      id: paymentRef.id,
      orgId,
      userId: ref?.userId ?? "",
      amountCad: zp.amountCad,
      provider: "zeffy" as const,
      providerPaymentId: zp.id,
      ...(zp.campaignId ? { providerCampaignId: zp.campaignId } : {}),
      ...(zp.createdAt ? { paidAt: zp.createdAt } : {}),
      ...(zp.refunded ? { refundedInZeffy: true } : {}),
      ...(ref?.memberId ? { memberId: ref.memberId } : {}),
      createdAt: prev?.createdAt ?? at,
    };
    const review = (kind: Payment["kind"], reviewReason: string, extra: Partial<Payment> = {}): ApplyOutcome => {
      if (retry && prev.reviewReason === reviewReason) return "already_recorded";
      tx.set(paymentRef, { ...base, kind, status: "needs_review", reviewReason, ...extra } satisfies Payment);
      return "needs_review";
    };

    if (!ref) return review("unknown", "missing_reference");
    if (accountOrgId && !sameId(ref.orgId, accountOrgId)) return review("unknown", "wrong_org", { orgId: accountOrgId });
    if (zp.currency !== "cad") return review("unknown", "not_cad");
    if (zp.refunded) return review("unknown", "refunded_before_applied");

    const holder = await tx.get(db.doc(`users/${ref.userId}`));
    if (!holder.exists) return review("unknown", "unknown_user");

    if (ref.kind === "donation") {
      tx.set(paymentRef, { ...base, kind: "donation", status: "applied" } satisfies Payment);
      return "applied";
    }

    if (ref.kind === "pack") {
      const pack = (await tx.get(db.doc(`creditPackages/${ref.itemId}`))).data() as CreditPackage | undefined;
      if (!pack || pack.orgId !== ref.orgId) return review("credit_pack", "unknown_package", { packageId: ref.itemId });
      if (pack.priceCad !== zp.amountCad) return review("credit_pack", "amount_mismatch", { packageId: ref.itemId });
      tx.set(paymentRef, { ...base, kind: "credit_pack", packageId: ref.itemId, status: "applied" } satisfies Payment);
      tx.create(db.collection("creditLedger").doc(), {
        userId: ref.userId,
        orgId: ref.orgId,
        amount: pack.credits,
        reason: "purchase",
        paymentId: paymentRef.id,
        createdAt: at,
      });
      return "applied";
    }

    // Season enrolment
    const series = (await tx.get(db.doc(`sessionSeries/${ref.itemId}`))).data() as SessionSeries | undefined;
    const member = ref.memberId ? ((await tx.get(db.doc(`users/${ref.userId}/family/${ref.memberId}`))).data() as FamilyMember | undefined) : undefined;
    if (!series || series.orgId !== ref.orgId || series.type !== "training") return review("season", "unknown_series", { seriesId: ref.itemId });
    if (ref.memberId && !member) return review("season", "unknown_member", { seriesId: ref.itemId });
    if (series.seasonPriceCad !== zp.amountCad) return review("season", "amount_or_item_mismatch", { seriesId: ref.itemId });

    const upcoming = await tx.get(db.collection("sessions").where("seriesId", "==", ref.itemId).where("startsAt", ">", at));
    tx.set(paymentRef, { ...base, kind: "season", seriesId: ref.itemId, status: "applied" } satisfies Payment);
    const enrolmentRef = db.collection("seasonEnrolments").doc();
    tx.create(enrolmentRef, {
      id: enrolmentRef.id,
      orgId: ref.orgId,
      seriesId: ref.itemId,
      userId: ref.userId,
      ...(ref.memberId ? { memberId: ref.memberId } : {}),
      paymentId: paymentRef.id,
      createdAt: at,
    });
    const displayName = member?.firstName ?? (holder.data() as User).name ?? "Player";
    for (const doc of upcoming.docs) {
      const session = doc.data() as Session;
      const bookingId = `${doc.id}_${ref.memberId ?? ref.userId}`;
      const booking: Booking = {
        id: bookingId,
        orgId: ref.orgId,
        sessionId: doc.id,
        userId: ref.userId,
        ...(ref.memberId ? { memberId: ref.memberId } : {}),
        displayName,
        status: "confirmed",
        viaSeasonEnrolment: enrolmentRef.id,
        createdAt: at,
      };
      tx.set(db.doc(`bookings/${bookingId}`), booking);
      tx.update(doc.ref, { bookedCount: session.bookedCount + 1 });
    }
    return "applied";
  });
}

/**
 * Zeffy webhook. Verifies the Zeffy-Signature header, then re-reads the payment
 * from Zeffy's API (the body is never trusted for amounts) and applies it.
 * Returns 5xx on temporary failures so Zeffy retries.
 */
export const zeffyWebhook = onRequest(
  { region: REGION, secrets: [ZEFFY_API_KEY, ZEFFY_WEBHOOK_SECRET], maxInstances: 5 },
  async (req, res) => {
    if (req.method !== "POST") {
      res.status(405).send("Method not allowed");
      return;
    }
    const signature = req.get("Zeffy-Signature") ?? undefined;
    if (!verifyZeffySignature(signature, req.rawBody, ZEFFY_WEBHOOK_SECRET.value())) {
      logger.warn("Zeffy webhook rejected: bad or missing signature");
      res.status(401).send("Unauthorized");
      return;
    }
    const event = parseZeffyEvent(req.body);
    if (!event) {
      logger.warn("Zeffy webhook without a payment id", { type: (req.body as { type?: unknown })?.type });
      res.status(200).json({ applied: false, reason: "no_payment_id" });
      return;
    }
    try {
      const raw = await getZeffyPayment(ZEFFY_API_KEY.value(), event.paymentId);
      const zp = raw ? readZeffyPayment(raw) : null;
      if (!zp) {
        logger.warn("Zeffy payment not readable", { type: event.type, paymentId: event.paymentId });
        res.status(200).json({ applied: false, reason: "payment_not_found" });
        return;
      }
      const outcome = await applyZeffyPayment(zp, await zeffyOrgId());
      logger.info("Zeffy webhook", { type: event.type, paymentId: zp.id, outcome });
      if (outcome === "needs_review") logger.warn("Zeffy payment shape", { paymentId: zp.id, amountCad: zp.amountCad, hasReference: !!zp.reference, shape: describeShape(raw) });
      res.status(200).json({ outcome });
    } catch (err) {
      logger.error("Zeffy webhook failed; Zeffy will retry", { paymentId: event.paymentId, err: String(err) });
      res.status(503).json({ error: "temporary" });
    }
  },
);

/**
 * Safety net: every 2 minutes, lists recent succeeded payments from Zeffy and
 * applies any the webhook missed. One Zeffy API call per run for a small org
 * (Zeffy allows 100 a minute); about 22,000 runs a month, inside the free tiers.
 */
export const reconcileZeffyPayments = onSchedule(
  { schedule: "every 2 minutes", region: REGION, secrets: [ZEFFY_API_KEY], retryCount: 0 },
  async () => {
    const since = Math.floor(Date.now() / 1000) - RECONCILE_LOOKBACK_DAYS * 24 * 3600;
    const raws = await listRecentZeffyPayments(ZEFFY_API_KEY.value(), since);
    const orgId = await zeffyOrgId();
    const counts: Record<string, number> = {};
    for (const raw of raws) {
      const zp = readZeffyPayment(raw);
      if (!zp) continue;
      const outcome = await applyZeffyPayment(zp, orgId);
      counts[outcome] = (counts[outcome] ?? 0) + 1;
      if (outcome === "needs_review") logger.warn("Zeffy payment shape", { paymentId: zp.id, amountCad: zp.amountCad, hasReference: !!zp.reference, shape: describeShape(raw) });
    }
    logger.info("Zeffy reconcile", { seen: raws.length, ...counts });
  },
);
