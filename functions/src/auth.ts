import { HttpsError, type CallableRequest } from "firebase-functions/v2/https";
import type { Membership } from "@fsp/shared";
import { db } from "./firebase";

export function requireUid(req: CallableRequest<unknown>): string {
  const uid = req.auth?.uid;
  if (!uid) throw new HttpsError("unauthenticated", "Sign in first.");
  return uid;
}

export const membershipId = (orgId: string, userId: string) => `${orgId}_${userId}`;

export async function requireOrgAdmin(orgId: string, uid: string): Promise<void> {
  const snap = await db.doc(`memberships/${membershipId(orgId, uid)}`).get();
  const m = snap.data() as Membership | undefined;
  if (m?.role !== "admin") throw new HttpsError("permission-denied", "Organization admins only.");
}
