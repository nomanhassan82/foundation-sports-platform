// Security rules tests. Run with the Firestore emulator:
//   pnpm --dir tests/rules test:rules   (needs Java and firebase-tools)
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { deleteDoc, doc, getDoc, setDoc, updateDoc } from "firebase/firestore";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, it } from "vitest";

let env: RulesTestEnvironment;
const year = new Date().getUTCFullYear();

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: "demo-fsp",
    firestore: { rules: readFileSync(new URL("../../firestore.rules", import.meta.url), "utf8") },
  });
});
afterAll(() => env.cleanup());

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, "users/boss"), { firstName: "Pat", lastName: "Admin", name: "Pat Admin", isPlatformAdmin: true });
    await setDoc(doc(db, "organizations/club"), { name: "Club", status: "active", createdBy: "owner", sports: ["Tennis"], city: "Calgary", cancelWindowHours: 24 });
    await setDoc(doc(db, "organizations/newclub"), { name: "New Club", status: "pending", createdBy: "owner", sports: ["Tennis"], city: "Calgary", cancelWindowHours: 24 });
    await setDoc(doc(db, "memberships/club_owner"), { orgId: "club", userId: "owner", role: "admin", displayName: "Owner" });
    await setDoc(doc(db, "memberships/newclub_owner"), { orgId: "newclub", userId: "owner", role: "admin", displayName: "Owner" });
  });
});

const as = (uid: string) => env.authenticatedContext(uid).firestore();
const anon = () => env.unauthenticatedContext().firestore();

describe("user profile and family", () => {
  it("lets a person create and edit only their own profile", async () => {
    await assertSucceeds(setDoc(doc(as("u1"), "users/u1"), { id: "u1", firstName: "Sam", lastName: "Lee", name: "Sam Lee", createdAt: "x" }));
    await assertFails(setDoc(doc(as("u1"), "users/u2"), { firstName: "Sam", lastName: "Lee" }));
    await assertFails(setDoc(doc(as("u3"), "users/u3"), { firstName: "Sam", lastName: "Lee", isPlatformAdmin: true }));
    await assertSucceeds(updateDoc(doc(as("u1"), "users/u1"), { phone: "403" }));
    await assertFails(updateDoc(doc(as("u1"), "users/u1"), { isPlatformAdmin: true }));
  });

  it("lets the account holder add a spouse and a child with consent", async () => {
    const db = as("u1");
    await assertSucceeds(setDoc(doc(db, "users/u1/family/m1"), { accountHolderId: "u1", relation: "spouse", firstName: "Sara" }));
    await assertSucceeds(setDoc(doc(db, "users/u1/family/m2"), { accountHolderId: "u1", relation: "child", firstName: "Ali", birthYear: year - 8, guardianConsentAt: "x" }));
    await assertSucceeds(getDoc(doc(db, "users/u1/family/m2")));
    await assertSucceeds(deleteDoc(doc(db, "users/u1/family/m1")));
  });

  it("rejects a young child without consent, a child without a birth year, and other accounts", async () => {
    await assertFails(setDoc(doc(as("u1"), "users/u1/family/m3"), { accountHolderId: "u1", relation: "child", firstName: "Ali", birthYear: year - 8 }));
    await assertFails(setDoc(doc(as("u1"), "users/u1/family/m4"), { accountHolderId: "u1", relation: "child", firstName: "Ali" }));
    await assertFails(setDoc(doc(as("u1"), "users/u1/family/m5"), { accountHolderId: "u1", relation: "cousin", firstName: "Ali" }));
    await assertFails(setDoc(doc(as("u2"), "users/u1/family/m6"), { accountHolderId: "u1", relation: "spouse", firstName: "X" }));
    await assertFails(getDoc(doc(as("u2"), "users/u1/family/m2")));
  });
});

describe("organizations", () => {
  it("shows active orgs to anyone and pending orgs only to their admin and platform admins", async () => {
    await assertSucceeds(getDoc(doc(anon(), "organizations/club")));
    await assertFails(getDoc(doc(anon(), "organizations/newclub")));
    await assertFails(getDoc(doc(as("u1"), "organizations/newclub")));
    await assertSucceeds(getDoc(doc(as("owner"), "organizations/newclub")));
    await assertSucceeds(getDoc(doc(as("boss"), "organizations/newclub")));
  });

  it("lets only platform admins approve an org", async () => {
    await assertFails(updateDoc(doc(as("owner"), "organizations/newclub"), { status: "active" }));
    await assertSucceeds(updateDoc(doc(as("boss"), "organizations/newclub"), { status: "active", approvedAt: "x" }));
  });

  it("lets an org admin edit profile fields but not create orgs directly", async () => {
    await assertSucceeds(updateDoc(doc(as("owner"), "organizations/club"), { cancelWindowHours: 12 }));
    await assertSucceeds(updateDoc(doc(as("owner"), "organizations/club"), { topUpAmountsCad: [70, 100] }));
    await assertFails(updateDoc(doc(as("u1"), "organizations/club"), { topUpAmountsCad: [1] }));
    await assertFails(setDoc(doc(as("u1"), "organizations/mine"), { name: "Mine", status: "active", createdBy: "u1" }));
  });
});

describe("memberships", () => {
  it("lets a person join an active org as a player only", async () => {
    await assertSucceeds(setDoc(doc(as("u1"), "memberships/club_u1"), { id: "club_u1", orgId: "club", userId: "u1", role: "player", displayName: "Sam Lee", joinedAt: "x" }));
    await assertFails(setDoc(doc(as("u2"), "memberships/club_u2"), { orgId: "club", userId: "u2", role: "admin", displayName: "X" }));
    await assertFails(setDoc(doc(as("u2"), "memberships/newclub_u2"), { orgId: "newclub", userId: "u2", role: "player", displayName: "X" }));
    await assertFails(setDoc(doc(as("u2"), "memberships/club_u3"), { orgId: "club", userId: "u3", role: "player", displayName: "X" }));
  });
});

describe("money data", () => {
  it("blocks app writes to bookings, ledger and payments", async () => {
    await assertFails(setDoc(doc(as("u1"), "creditLedger/x"), { userId: "u1", orgId: "club", amountCents: 10000 }));
    await assertFails(setDoc(doc(as("u1"), "bookings/x"), { userId: "u1", orgId: "club", status: "confirmed" }));
    await assertFails(setDoc(doc(as("u1"), "payments/x"), { userId: "u1", orgId: "club" }));
  });
});
