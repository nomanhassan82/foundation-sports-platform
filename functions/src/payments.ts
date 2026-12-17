import { logger } from "firebase-functions";
import { defineSecret } from "firebase-functions/params";
import { onRequest } from "firebase-functions/v2/https";
import { onSchedule } from "firebase-functions/v2/scheduler";
import type { PlayerReference } from "@fsp/shared";
import { toCents, type Payment } from "@fsp/shared";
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
const RECONCILE_LOOKBACK_DAYS = 3;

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
 * Records one payment read from Zeffy's API and applies it: a top-up adds the
 * amount paid to the account holder's wallet for that org; a donation is recorded.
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

    if (ref.kind === "topup") {
      // itemId is the top-up amount in cents; the player must have paid exactly that.
      const expected = /^\d{1,7}$/.test(ref.itemId) ? Number(ref.itemId) : NaN;
      if (!Number.isInteger(expected) || expected <= 0) return review("topup", "unknown_topup");
      if (toCents(zp.amountCad) !== expected) return review("topup", "amount_mismatch");
      tx.set(paymentRef, { ...base, kind: "topup", topUpCents: expected, status: "applied" } satisfies Payment);
      tx.create(db.collection("creditLedger").doc(), {
        userId: ref.userId,
        orgId: ref.orgId,
        amountCents: expected,
        reason: "topup",
        paymentId: paymentRef.id,
        createdAt: at,
      });
      return "applied";
    }

    // Credit packs and Zeffy season items were retired for the wallet. An
    // admin can apply such a payment as a wallet top-up from Payments.
    return review(ref.kind === "pack" ? "credit_pack" : "season", "retired_item", ref.kind === "pack" ? { packageId: ref.itemId } : { seriesId: ref.itemId });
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
 * Safety net: every 15 minutes, lists recent succeeded payments from Zeffy and
 * applies any the webhook missed (the webhook normally applies them in seconds).
 * One Zeffy API call per run for a small org; about 3,000 runs a month.
 */
export const reconcileZeffyPayments = onSchedule(
  { schedule: "every 15 minutes", region: REGION, secrets: [ZEFFY_API_KEY], retryCount: 0 },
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
