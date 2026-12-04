import { HttpsError, onCall } from "firebase-functions/v2/https";
import { requireOrgAdmin, requireUid } from "./auth";
import { db, nowIso, REGION } from "./firebase";

/**
 * Org admin adds or removes credits, e.g. after refunding unused credits in Zeffy.
 * Every change lands in the ledger and the audit log.
 */
export const adjustCredits = onCall<{ orgId: string; userId: string; amount: number; note: string }>(
  { region: REGION },
  async (req) => {
    const uid = requireUid(req);
    const { orgId, userId, amount, note } = req.data ?? {};
    if (typeof orgId !== "string" || typeof userId !== "string") throw new HttpsError("invalid-argument", "orgId and userId are required.");
    if (!Number.isInteger(amount) || amount === 0 || Math.abs(amount) > 100) throw new HttpsError("invalid-argument", "amount must be a whole number from -100 to 100, not 0.");
    if (typeof note !== "string" || note.trim().length < 3) throw new HttpsError("invalid-argument", "Add a short note explaining the change.");
    await requireOrgAdmin(orgId, uid);

    const at = nowIso();
    const batch = db.batch();
    batch.create(db.collection("creditLedger").doc(), {
      userId,
      orgId,
      amount,
      reason: "admin_adjust",
      actorId: uid,
      note: note.trim(),
      createdAt: at,
    });
    batch.create(db.collection("auditLog").doc(), {
      actorId: uid,
      orgId,
      action: "adjust_credits",
      target: `${userId}:${amount}`,
      at,
    });
    await batch.commit();
    return { ok: true };
  },
);
