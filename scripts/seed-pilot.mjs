// Creates the pilot organization, its first admin and the credit packs.
// Run by .github/workflows/seed.yml (or locally with application default credentials).
import { createRequire } from "node:module";

const require = createRequire(new URL("../functions/package.json", import.meta.url));
const { initializeApp } = require("firebase-admin/app");
const { getAuth } = require("firebase-admin/auth");
const { getFirestore } = require("firebase-admin/firestore");

const { ORG_NAME, ADMIN_EMAIL, PLATFORM_ADMIN } = process.env;
if (!ORG_NAME || !ADMIN_EMAIL) throw new Error("ORG_NAME and ADMIN_EMAIL are required");

initializeApp();
const auth = getAuth();
const db = getFirestore();
const now = new Date().toISOString();
const slug = ORG_NAME.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);

let user;
try {
  user = await auth.getUserByEmail(ADMIN_EMAIL);
  console.log("Admin account already exists.");
} catch {
  user = await auth.createUser({ email: ADMIN_EMAIL, emailVerified: false });
  console.log("Created admin account.");
}

const createIfMissing = async (path, data) => {
  const ref = db.doc(path);
  if ((await ref.get()).exists) return console.log(`Kept existing ${path}`);
  await ref.set(data);
  console.log(`Created ${path}`);
};

await createIfMissing(`users/${user.uid}`, {
  id: user.uid,
  firstName: ADMIN_EMAIL.split("@")[0],
  lastName: "Admin",
  name: `${ADMIN_EMAIL.split("@")[0]} Admin`,
  email: ADMIN_EMAIL,
  ...(PLATFORM_ADMIN === "true" ? { isPlatformAdmin: true } : {}),
  createdAt: now,
});
await createIfMissing(`organizations/${slug}`, {
  id: slug,
  name: ORG_NAME,
  sports: ["Badminton", "Tennis", "Basketball", "Football"],
  city: "Calgary",
  cancelWindowHours: 24,
  status: "active",
  createdBy: user.uid,
  createdAt: now,
  approvedAt: now,
});
await createIfMissing(`memberships/${slug}_${user.uid}`, {
  id: `${slug}_${user.uid}`,
  orgId: slug,
  userId: user.uid,
  displayName: ADMIN_EMAIL,
  role: "admin",
  joinedAt: now,
});
await createIfMissing(`creditPackages/${slug}-pack-5`, { id: `${slug}-pack-5`, orgId: slug, name: "5 sessions", credits: 5, priceCad: 70 });
await createIfMissing(`creditPackages/${slug}-pack-10`, { id: `${slug}-pack-10`, orgId: slug, name: "10 sessions", credits: 10, priceCad: 100 });
// The Zeffy account behind ZEFFY_API_KEY belongs to this org. Payments without a
// valid player reference are listed for this org's admins to review.
await createIfMissing("platformConfig/zeffy", { orgId: slug, updatedAt: now });

// The admin sets their own password from this link (valid for a limited time).
// It is printed to the workflow log, which only people with access to this private repo can read.
const link = await auth.generatePasswordResetLink(ADMIN_EMAIL);
console.log(`\nSet the admin password here, then sign in to the admin web app:\n${link}\n`);
