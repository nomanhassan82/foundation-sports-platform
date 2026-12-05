import { signOut } from "firebase/auth";
import { collection, onSnapshot, query, where } from "firebase/firestore";
import { httpsCallable } from "firebase/functions";
import { useEffect, useState, type FormEvent } from "react";
import type { Organization } from "@fsp/shared";
import { auth, db, functions } from "../firebase";

const register = httpsCallable<{ name: string; city: string; sports: string[] }, { orgId: string }>(functions, "registerOrganization");
const SPORTS = ["Badminton", "Tennis", "Basketball", "Football", "Soccer", "Volleyball", "Pickleball"];

/** Shown to a signed-in person who doesn't run an organization yet. */
export function RegisterOrganization() {
  const [name, setName] = useState("");
  const [city, setCity] = useState("Calgary");
  const [sports, setSports] = useState<string[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [mine, setMine] = useState<Organization[]>([]);

  useEffect(() => {
    const uid = auth.currentUser?.uid;
    if (!uid) return;
    return onSnapshot(query(collection(db, "organizations"), where("createdBy", "==", uid)), (snap) =>
      setMine(snap.docs.map((d) => d.data() as Organization)),
    );
  }, []);

  const toggle = (s: string) => setSports((cur) => (cur.includes(s) ? cur.filter((x) => x !== s) : [...cur, s]));

  async function submit(e: FormEvent) {
    e.preventDefault();
    setMessage(null);
    if (sports.length === 0) return setMessage("Pick at least one sport.");
    setBusy(true);
    try {
      await register({ name, city, sports });
      // The membership listener in App switches to the org automatically.
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Could not register the organization.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="center">
      <form className="card wide" onSubmit={submit}>
        <h1>Register your organization</h1>
        <p className="muted">You'll be its first admin. The platform team approves new organizations before players can find them.</p>
        <label>Organization name <input value={name} onChange={(e) => setName(e.target.value)} required minLength={3} maxLength={80} /></label>
        <label>City <input value={city} onChange={(e) => setCity(e.target.value)} required /></label>
        <fieldset>
          <legend>Sports</legend>
          {SPORTS.map((s) => (
            <label key={s} className="inline"><input type="checkbox" checked={sports.includes(s)} onChange={() => toggle(s)} /> {s}</label>
          ))}
        </fieldset>
        {message && <p className="error">{message}</p>}
        <button type="submit" disabled={busy}>Register organization</button>
      </form>
      {mine.length > 0 && (
        <p className="muted">Your registrations: {mine.map((o) => `${o.name} (${o.status})`).join(", ")}</p>
      )}
      <button className="link" onClick={() => signOut(auth)}>Sign out</button>
    </div>
  );
}
