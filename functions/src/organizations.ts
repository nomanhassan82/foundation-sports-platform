import { HttpsError, onCall } from "firebase-functions/v2/https";
import { orgSlug, type Membership, type Organization, type User } from "@fsp/shared";
import { requireUid } from "./auth";
import { db, nowIso, REGION } from "./firebase";

/**
 * A signed-in person registers a new organization. It starts as "pending" and
 * they become its first admin; a platform admin approves it before players
 * can find it. One pending registration per person at a time.
 */
export const registerOrganization = onCall<{ name: string; city: string; sports: string[] }>({ region: REGION }, async (req) => {
  const uid = requireUid(req);
  const name = String(req.data?.name ?? "").trim();
  const city = String(req.data?.city ?? "").trim();
  const sports = Array.isArray(req.data?.sports)
    ? req.data.sports.map((s) => String(s).trim()).filter(Boolean).slice(0, 12)
    : [];
  if (name.length < 3 || name.length > 80) throw new HttpsError("invalid-argument", "Organization name must be 3 to 80 characters.");
  if (!city) throw new HttpsError("invalid-argument", "City is required.");
  if (sports.length === 0) throw new HttpsError("invalid-argument", "Add at least one sport.");

  const pending = await db.collection("organizations").where("createdBy", "==", uid).where("status", "==", "pending").limit(1).get();
  if (!pending.empty) throw new HttpsError("already-exists", "You already have an organization waiting for approval.");

  const base = orgSlug(name) || "org";
  const user = (await db.doc(`users/${uid}`).get()).data() as User | undefined;

  return db.runTransaction(async (tx) => {
    // Find a free id: base, base-2, base-3 ...
    let orgId = base;
    for (let i = 2; (await tx.get(db.doc(`organizations/${orgId}`))).exists; i++) {
      if (i > 50) throw new HttpsError("resource-exhausted", "Try a more specific organization name.");
      orgId = `${base}-${i}`;
    }
    const at = nowIso();
    const org: Organization = {
      id: orgId,
      name,
      sports,
      city,
      cancelWindowHours: 24,
      status: "pending",
      createdBy: uid,
      createdAt: at,
    };
    const membership: Membership = {
      id: `${orgId}_${uid}`,
      orgId,
      userId: uid,
      displayName: user?.name ?? req.auth?.token.email ?? "Admin",
      role: "admin",
      joinedAt: at,
    };
    tx.create(db.doc(`organizations/${orgId}`), org);
    tx.create(db.doc(`memberships/${membership.id}`), membership);
    tx.create(db.collection("creditPackages").doc(`${orgId}-pack-5`), { id: `${orgId}-pack-5`, orgId, name: "5 sessions", credits: 5, priceCad: 70 });
    tx.create(db.collection("creditPackages").doc(`${orgId}-pack-10`), { id: `${orgId}-pack-10`, orgId, name: "10 sessions", credits: 10, priceCad: 100 });
    return { orgId };
  });
});
