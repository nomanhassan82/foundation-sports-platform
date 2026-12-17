import { onAuthStateChanged, signOut, type User as AuthUser } from "firebase/auth";
import { collection, doc, onSnapshot, query, where } from "firebase/firestore";
import { useEffect, useState } from "react";
import type { Membership, Organization, User } from "@fsp/shared";
import { auth, db } from "./firebase";
import { Dashboard } from "./pages/Dashboard";
import { Members } from "./pages/Members";
import { Organizations } from "./pages/Organizations";
import { Payments } from "./pages/Payments";
import { RegisterOrganization } from "./pages/RegisterOrganization";
import { Series } from "./pages/Series";
import { Settings } from "./pages/Settings";
import { SignIn } from "./pages/SignIn";
import { Sponsors } from "./pages/Sponsors";

type Page = "dashboard" | "series" | "members" | "payments" | "sponsors" | "settings" | "organizations";

const ORG_PAGES: { key: Page; label: string }[] = [
  { key: "dashboard", label: "Dashboard" },
  { key: "series", label: "Sessions & seasons" },
  { key: "members", label: "Members & credits" },
  { key: "payments", label: "Payments" },
  { key: "sponsors", label: "Sponsors" },
  { key: "settings", label: "Settings" },
];

export function App() {
  const [authUser, setAuthUser] = useState<AuthUser | null | undefined>(undefined);
  const [profile, setProfile] = useState<User | null>(null);
  const [adminOrgIds, setAdminOrgIds] = useState<string[] | null>(null);
  const [orgId, setOrgId] = useState<string | null>(null);
  const [org, setOrg] = useState<Organization | null>(null);
  const [page, setPage] = useState<Page>("dashboard");

  useEffect(() => onAuthStateChanged(auth, setAuthUser), []);

  useEffect(() => {
    if (!authUser) {
      setProfile(null);
      setAdminOrgIds(null);
      return;
    }
    const unsubProfile = onSnapshot(doc(db, "users", authUser.uid), (s) => setProfile((s.data() as User) ?? null));
    const unsubOrgs = onSnapshot(
      query(collection(db, "memberships"), where("userId", "==", authUser.uid), where("role", "==", "admin")),
      (snap) => setAdminOrgIds(snap.docs.map((d) => (d.data() as Membership).orgId)),
    );
    return () => {
      unsubProfile();
      unsubOrgs();
    };
  }, [authUser]);

  useEffect(() => {
    if (adminOrgIds && adminOrgIds.length > 0 && (!orgId || !adminOrgIds.includes(orgId))) setOrgId(adminOrgIds[0]);
    if (adminOrgIds && adminOrgIds.length === 0) setOrgId(null);
  }, [adminOrgIds, orgId]);

  useEffect(() => {
    if (!orgId) return setOrg(null);
    return onSnapshot(doc(db, "organizations", orgId), (s) => setOrg((s.data() as Organization) ?? null));
  }, [orgId]);

  if (authUser === undefined) return <p className="center">Loading…</p>;
  if (!authUser) return <SignIn />;
  if (adminOrgIds === null) return <p className="center">Loading…</p>;

  const isPlatformAdmin = profile?.isPlatformAdmin === true;
  if (adminOrgIds.length === 0 && !isPlatformAdmin) return <RegisterOrganization />;

  const pages = [...(orgId ? ORG_PAGES : []), ...(isPlatformAdmin ? [{ key: "organizations" as Page, label: "All organizations" }] : [])];
  const current = pages.some((p) => p.key === page) ? page : pages[0].key;

  return (
    <div className="layout">
      <nav>
        <strong>Sports Admin</strong>
        {adminOrgIds.length > 1 && (
          <select value={orgId ?? ""} onChange={(e) => setOrgId(e.target.value)} aria-label="Organization">
            {adminOrgIds.map((id) => <option key={id} value={id}>{id}</option>)}
          </select>
        )}
        {org && <span className="muted">{org.name}</span>}
        {pages.map((p) => (
          <button key={p.key} className={current === p.key ? "active" : ""} onClick={() => setPage(p.key)}>{p.label}</button>
        ))}
        <button onClick={() => signOut(auth)}>Sign out</button>
      </nav>
      <main>
        {org?.status === "pending" && (
          <p className="banner">{org.name} is waiting for approval. You can set it up now; players can find it once it's approved.</p>
        )}
        {org?.status === "suspended" && <p className="banner error">{org.name} is suspended. Contact the platform team.</p>}
        {current === "dashboard" && orgId && <Dashboard orgId={orgId} />}
        {current === "series" && orgId && <Series orgId={orgId} />}
        {current === "members" && orgId && <Members orgId={orgId} />}
        {current === "payments" && orgId && <Payments orgId={orgId} />}
        {current === "sponsors" && orgId && <Sponsors orgId={orgId} />}
        {current === "settings" && orgId && <Settings orgId={orgId} />}
        {current === "organizations" && <Organizations />}
      </main>
    </div>
  );
}
