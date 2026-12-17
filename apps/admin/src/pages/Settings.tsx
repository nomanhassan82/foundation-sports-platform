import { doc, onSnapshot, updateDoc } from "firebase/firestore";
import { useEffect, useState, type FormEvent } from "react";
import type { Organization } from "@fsp/shared";
import { db } from "../firebase";

/** Organization profile, booking rules, Zeffy form link and wallet top-up amounts. */
export function Settings({ orgId }: { orgId: string }) {
  const [org, setOrg] = useState<Organization | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => onSnapshot(doc(db, "organizations", orgId), (s) => setOrg(s.data() as Organization)), [orgId]);

  if (!org) return <p>Loading…</p>;

  async function saveOrg(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const zeffy = String(f.get("zeffyFormUrl") ?? "").trim();
    if (zeffy && !zeffy.startsWith("https://")) return setMessage("The Zeffy link must start with https://");
    const topUps = String(f.get("topUps") ?? "").split(",").map((s) => s.trim()).filter(Boolean).map(Number);
    if (topUps.some((n) => !Number.isFinite(n) || n <= 0 || n > 1000)) return setMessage("Top-up amounts must be dollar amounts from 1 to 1000, separated by commas.");
    await updateDoc(doc(db, "organizations", orgId), {
      name: String(f.get("name")).trim(),
      city: String(f.get("city")).trim(),
      sports: String(f.get("sports")).split(",").map((s) => s.trim()).filter(Boolean),
      cancelWindowHours: Number(f.get("cancelWindowHours")),
      zeffyFormUrl: zeffy,
      topUpAmountsCad: [...new Set(topUps)].sort((a, b) => a - b),
    });
    setMessage("Organization saved.");
  }

  return (
    <section>
      <h1>Organization settings</h1>
      <form className="card wide" onSubmit={saveOrg}>
        <label>Name <input name="name" defaultValue={org.name} required /></label>
        <label>City <input name="city" defaultValue={org.city} required /></label>
        <label>Sports (comma separated) <input name="sports" defaultValue={org.sports.join(", ")} /></label>
        <label>Cancellation window (hours before start) <input name="cancelWindowHours" type="number" min={0} max={168} defaultValue={org.cancelWindowHours} /></label>
        <label>Zeffy form link <input name="zeffyFormUrl" type="url" defaultValue={org.zeffyFormUrl ?? ""} placeholder="https://www.zeffy.com/..." /></label>
        <label>Wallet top-up amounts in CAD, comma separated <input name="topUps" defaultValue={(org.topUpAmountsCad ?? []).join(", ")} placeholder="70, 100" /></label>
        <p className="muted">Each amount needs a matching item on your Zeffy form at exactly that price, e.g. "Wallet top-up $70". Drop-in and season prices are set per series under Sessions.</p>
        <button type="submit">Save</button>
      </form>
      {message && <p>{message}</p>}
    </section>
  );
}
