import { FieldValue, type Transaction } from "firebase-admin/firestore";
import { HttpsError, onCall } from "firebase-functions/v2/https";
import { toCents, type Booking, type FamilyMember, type SeasonEnrolment, type Session, type SessionSeries, type User } from "@fsp/shared";
import { membershipId, requireOrgAdmin, requireUid } from "./auth";
import { db, nowIso, REGION } from "./firebase";

/**
 * The household's wallet balance in one org, in cents, read inside a
 * transaction. Old credit entries have no amountCents and count as 0.
 */
export async function walletBalanceTx(tx: Transaction, userId: string, orgId: string): Promise<number> {
  const ledger = await tx.get(db.collection("creditLedger").where("userId", "==", userId).where("orgId", "==", orgId));
  return ledger.docs.reduce((sum, d) => {
    const c = d.get("amountCents");
    return sum + (typeof c === "number" ? c : 0);
  }, 0);
}

/**
 * The account holder enrols themselves or a family member in a kids training
 * season, paid once from the wallet at the season price. Books every upcoming
 * class of the season.
 */
export const enrolInSeason = onCall<{ seriesId: string; memberId?: string }>({ region: REGION }, async (req) => {
  const uid = requireUid(req);
  const { seriesId, memberId } = req.data ?? {};
  if (typeof seriesId !== "string") throw new HttpsError("invalid-argument", "seriesId is required.");
  if (memberId !== undefined && typeof memberId !== "string") throw new HttpsError("invalid-argument", "memberId must be a string.");

  return db.runTransaction(async (tx) => {
    const series = (await tx.get(db.doc(`sessionSeries/${seriesId}`))).data() as SessionSeries | undefined;
    if (!series || series.type !== "training") throw new HttpsError("not-found", "Season not found.");
    if (typeof series.seasonPriceCad !== "number" || series.seasonPriceCad <= 0) throw new HttpsError("failed-precondition", "This season has no price yet.");
    const at = nowIso();
    if (series.endsOn && series.endsOn < at.slice(0, 10)) throw new HttpsError("failed-precondition", "This season has ended.");

    if (!(await tx.get(db.doc(`memberships/${membershipId(series.orgId, uid)}`))).exists) {
      throw new HttpsError("permission-denied", "Join this organization first.");
    }
    const member = memberId ? ((await tx.get(db.doc(`users/${uid}/family/${memberId}`))).data() as FamilyMember | undefined) : undefined;
    if (memberId && !member) throw new HttpsError("not-found", "Family member not found.");
    const holder = (await tx.get(db.doc(`users/${uid}`))).data() as User | undefined;

    const previous = await tx.get(db.collection("seasonEnrolments").where("seriesId", "==", seriesId).where("userId", "==", uid));
    if (previous.docs.some((d) => ((d.data() as SeasonEnrolment).memberId ?? null) === (memberId ?? null))) {
      throw new HttpsError("already-exists", "Already enrolled in this season.");
    }

    const priceCents = toCents(series.seasonPriceCad);
    const balanceCents = await walletBalanceTx(tx, uid, series.orgId);
    if (balanceCents < priceCents) throw new HttpsError("failed-precondition", "Your wallet doesn't have enough for this season. Top up first.", { reason: "low_balance" });

    const upcoming = await tx.get(db.collection("sessions").where("seriesId", "==", seriesId).where("startsAt", ">", at));
    const sessions = upcoming.docs.filter((d) => (d.data() as Session).status === "scheduled");
    if (sessions.some((d) => (d.data() as Session).bookedCount >= (d.data() as Session).capacity)) {
      throw new HttpsError("failed-precondition", "This season is full.");
    }

    const enrolmentRef = db.collection("seasonEnrolments").doc();
    const enrolment: SeasonEnrolment = {
      id: enrolmentRef.id,
      orgId: series.orgId,
      seriesId,
      userId: uid,
      ...(memberId ? { memberId } : {}),
      paidCents: priceCents,
      createdAt: at,
    };
    tx.create(enrolmentRef, enrolment);
    tx.create(db.collection("creditLedger").doc(), {
      userId: uid,
      orgId: series.orgId,
      amountCents: -priceCents,
      reason: "season",
      enrolmentId: enrolmentRef.id,
      note: `${series.title}${member ? ` for ${member.firstName}` : ""}`,
      createdAt: at,
    });
    const displayName = member?.firstName ?? holder?.name ?? "Player";
    for (const doc of sessions) {
      const bookingId = `${doc.id}_${memberId ?? uid}`;
      const booking: Booking = {
        id: bookingId,
        orgId: series.orgId,
        sessionId: doc.id,
        userId: uid,
        ...(memberId ? { memberId } : {}),
        displayName,
        status: "confirmed",
        viaSeasonEnrolment: enrolmentRef.id,
        createdAt: at,
      };
      tx.set(db.doc(`bookings/${bookingId}`), booking);
      tx.update(doc.ref, { bookedCount: FieldValue.increment(1) });
    }
    return { enrolmentId: enrolmentRef.id, sessions: sessions.length, balanceCents: balanceCents - priceCents };
  });
});

/**
 * Org admin adds or removes wallet money, e.g. after refunding unused balance
 * in Zeffy or refunding a season. Every change lands in the ledger and the audit log.
 */
export const adjustWallet = onCall<{ orgId: string; userId: string; amountCents: number; note: string }>({ region: REGION }, async (req) => {
  const uid = requireUid(req);
  const { orgId, userId, amountCents, note } = req.data ?? {};
  if (typeof orgId !== "string" || typeof userId !== "string") throw new HttpsError("invalid-argument", "orgId and userId are required.");
  if (!Number.isInteger(amountCents) || amountCents === 0 || Math.abs(amountCents) > 100000) {
    throw new HttpsError("invalid-argument", "Enter an amount between -$1,000 and $1,000, not $0.");
  }
  if (typeof note !== "string" || note.trim().length < 3) throw new HttpsError("invalid-argument", "Add a short note explaining the change.");
  await requireOrgAdmin(orgId, uid);

  const at = nowIso();
  const batch = db.batch();
  batch.create(db.collection("creditLedger").doc(), { userId, orgId, amountCents, reason: "admin_adjust", actorId: uid, note: note.trim(), createdAt: at });
  batch.create(db.collection("auditLog").doc(), { actorId: uid, orgId, action: "adjust_wallet", target: `${userId}:${amountCents}`, at });
  await batch.commit();
  return { ok: true };
});
