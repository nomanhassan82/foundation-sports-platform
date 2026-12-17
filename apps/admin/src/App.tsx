import { onAuthStateChanged, signInWithEmailAndPassword, signOut, type User } from "firebase/auth";
import { collection, getDocs, query, where } from "firebase/firestore";
import { useEffect, useState, type FormEvent } from "react";
import type { Membership } from "@fsp/shared";
import { auth, db } from "./firebase";
import { Dashboard } from "./pages/Dashboard";
import { Members } from "./pages/Members";
import { Series } from "./pages/Series";
import { Settings } from "./pages/Settings";

type Page = "dashboard" | "series" | "members" | "settings";

const PAGES: { key: Page; label: string }[] = [
  { key: "dashboard", label: "Dashboard" },
  { key: "series", label: "Sessions & seasons" },
  { key: "members", label: "Members & credits" },
  { key: "settings", label: "Settings" },
];

export function App() {
  const [user, setUser] = useState<User | null | undefined>(undefined);
  const [orgId, setOrgId] = useState<string | null>(null);
  const [page, setPage] = useState<Page>("dashboard");

  useEffect(() => onAuthStateChanged(auth, setUser), []);

  useEffect(() => {
    if (!user) return setOrgId(null);
    // An admin may manage several orgs; the MVP picks the first one.
    getDocs(query(collection(db, "memberships"), where("userId", "==", user.uid), where("role", "==", "admin"))).then((snap) =>
      setOrgId(snap.empty ? null : (snap.docs[0].data() as Membership).orgId),
    );
  }, [user]);

  if (user === undefined) return <p className="center">Loading…</p>;
  if (!user) return <SignIn />;
  if (!orgId) {
    return (
      <div className="center">
        <p>This account is not an admin of any organization.</p>
        <button onClick={() => signOut(auth)}>Sign out</button>
      </div>
    );
  }

  return (
    <div className="layout">
      <nav>
        <strong>Sports Admin</strong>
        {PAGES.map((p) => (
          <button key={p.key} className={page === p.key ? "active" : ""} onClick={() => setPage(p.key)}>{p.label}</button>
        ))}
        <button onClick={() => signOut(auth)}>Sign out</button>
      </nav>
      <main>
        {page === "dashboard" && <Dashboard orgId={orgId} />}
        {page === "series" && <Series orgId={orgId} />}
        {page === "members" && <Members orgId={orgId} />}
        {page === "settings" && <Settings orgId={orgId} />}
      </main>
    </div>
  );
}

function SignIn() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await signInWithEmailAndPassword(auth, email, password);
    } catch {
      setError("Sign-in failed. Check your email and password.");
    }
  }

  return (
    <form className="center card" onSubmit={submit}>
      <h1>Admin sign in</h1>
      <input type="email" placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} required />
      <input type="password" placeholder="Password" value={password} onChange={(e) => setPassword(e.target.value)} required />
      {error && <p className="error">{error}</p>}
      <button type="submit">Sign in</button>
    </form>
  );
}
