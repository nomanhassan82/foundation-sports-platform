import { collection, doc, onSnapshot, query, setDoc, updateDoc, where } from "firebase/firestore";
import { useEffect, useState, type FormEvent } from "react";
import type { CreditPackage, Organization } from "@fsp/shared";
import { db } from "../firebase";

/** Organization profile, booking rules, Zeffy form link and credit pack prices. */
export function Settings({ orgId }: { orgId: string }) {
  const [org, setOrg] = useState<Organization | null>(null);
  const [packs, setPacks] = useState<CreditPackage[]>([]);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => onSnapshot(doc(db, "organizations", orgId), (s) => setOrg(s.data() as Organization)), [orgId]);
  useEffect(
    () =>
      onSnapshot(query(collection(db, "creditPackages"), where("orgId", "==", orgId)), (snap) =>
        setPacks(snap.docs.map((d) => ({ ...(d.data() as CreditPackage), id: d.id })).sort((a, b) => a.credits - b.credits)),
      ),
    [orgId],
  );

  if (!org) return <p>Loading…</p>;

  async function saveOrg(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const zeffy = String(f.get("zeffyFormUrl") ?? "").trim();
    if (zeffy && !zeffy.startsWith("https://")) return setMessage("The Zeffy link must start with https://");
    await updateDoc(doc(db, "organizations", orgId), {
      name: String(f.get("name")).trim(),
      city: String(f.get("city")).trim(),
      sports: String(f.get("sports")).split(",").map((s) => s.trim()).filter(Boolean),
      cancelWindowHours: Number(f.get("cancelWindowHours")),
      zeffyFormUrl: zeffy,
    });
    setMessage("Organization saved.");
  }

  async function savePack(p: CreditPackage, priceCad: number) {
    await setDoc(doc(db, "creditPackages", p.id), { ...p, priceCad });
    setMessage(`${p.name} price saved.`);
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
        <button type="submit">Save</button>
      </form>

      <h2>Credit packs</h2>
      <table>
        <thead><tr><th>Pack</th><th>Credits</th><th>Price (CAD)</th><th /></tr></thead>
        <tbody>
          {packs.map((p) => <PackRow key={p.id} pack={p} onSave={savePack} />)}
        </tbody>
      </table>
      {message && <p>{message}</p>}
    </section>
  );
}

function PackRow({ pack, onSave }: { pack: CreditPackage; onSave: (p: CreditPackage, price: number) => void }) {
  const [price, setPrice] = useState(pack.priceCad);
  return (
    <tr>
      <td>{pack.name}</td>
      <td>{pack.credits}</td>
      <td><input type="number" min={1} value={price} onChange={(e) => setPrice(Number(e.target.value))} /></td>
      <td><button onClick={() => onSave(pack, price)} disabled={price === pack.priceCad}>Save</button></td>
    </tr>
  );
}
