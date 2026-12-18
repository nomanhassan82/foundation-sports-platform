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
    const amounts = [...new Set(topUps)].sort((a, b) => a - b);
    const formUrls: Record<string, string> = {};
    for (const cad of amounts) {
      const url = String(f.get(`topUpUrl_${cad}`) ?? "").trim();
      if (!url) continue;
      if (!url.startsWith("https://")) return setMessage(`The link for the $${cad} top-up must start with https://`);
      formUrls[String(cad)] = url;
    }
    await updateDoc(doc(db, "organizations", orgId), {
      name: String(f.get("name")).trim(),
      city: String(f.get("city")).trim(),
      sports: String(f.get("sports")).split(",").map((s) => s.trim()).filter(Boolean),
      cancelWindowHours: Number(f.get("cancelWindowHours")),
      zeffyFormUrl: zeffy,
      topUpAmountsCad: amounts,
      topUpFormUrls: formUrls,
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
        <p className="muted">
          Optional, recommended: make a separate Zeffy form for each amount with only that one item, and paste its link below. Players
          then can't pick a different amount than the one they chose in the app. Amounts without their own link use the Zeffy form link above.
          {(org.topUpAmountsCad ?? []).length === 0 && " Save your amounts first to see a link box for each."}
        </p>
        {(org.topUpAmountsCad ?? []).map((cad) => (
          <label key={cad}>Zeffy link for the ${cad} top-up only (optional) <input name={`topUpUrl_${cad}`} type="url" defaultValue={org.topUpFormUrls?.[String(cad)] ?? ""} placeholder="https://www.zeffy.com/..." /></label>
        ))}
        <button type="submit">Save</button>
      </form>
      {message && <p>{message}</p>}
    </section>
  );
}
