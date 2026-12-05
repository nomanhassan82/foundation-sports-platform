import { addDoc, collection, deleteDoc, doc, onSnapshot, query, updateDoc, where } from "firebase/firestore";
import { getDownloadURL, ref, uploadBytes } from "firebase/storage";
import { useEffect, useState, type FormEvent } from "react";
import type { PlacementSlot, Sponsor, SponsorPlacement } from "@fsp/shared";
import { db, storage } from "../firebase";
import { errorMessage } from "../format";

const SLOTS: { key: PlacementSlot; label: string }[] = [
  { key: "home", label: "Home banner" },
  { key: "org_page", label: "Organization page" },
  { key: "session_card", label: "Session cards" },
  { key: "confirmation", label: "Booking confirmation" },
];
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Edmonton" });

/**
 * Sponsors this organization sells. Each banner shows in the chosen places between
 * two dates. Kid-safe banners are the only ones shown on kids training screens.
 * No pop-ups, never in the middle of booking.
 */
export function Sponsors({ orgId }: { orgId: string }) {
  const [sponsors, setSponsors] = useState<Sponsor[]>([]);
  const [placements, setPlacements] = useState<SponsorPlacement[]>([]);
  const [name, setName] = useState("");

  useEffect(
    () => onSnapshot(query(collection(db, "sponsors"), where("orgId", "==", orgId)), (snap) => setSponsors(snap.docs.map((d) => ({ ...(d.data() as Sponsor), id: d.id })))),
    [orgId],
  );
  useEffect(
    () =>
      onSnapshot(query(collection(db, "sponsorPlacements"), where("orgId", "==", orgId)), (snap) =>
        setPlacements(snap.docs.map((d) => ({ ...(d.data() as SponsorPlacement), id: d.id }))),
      ),
    [orgId],
  );

  async function addSponsor(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    await addDoc(collection(db, "sponsors"), { orgId, name: name.trim(), active: true });
    setName("");
  }

  return (
    <section>
      <h1>Sponsors</h1>
      <form className="row" onSubmit={addSponsor}>
        <input placeholder="New sponsor name" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} />
        <button type="submit">Add sponsor</button>
      </form>
      {sponsors.length === 0 && <p className="muted">No sponsors yet.</p>}
      {sponsors.map((s) => (
        <SponsorCard key={s.id} orgId={orgId} sponsor={s} placements={placements.filter((p) => p.sponsorId === s.id)} />
      ))}
    </section>
  );
}

function SponsorCard({ orgId, sponsor, placements }: { orgId: string; sponsor: Sponsor; placements: SponsorPlacement[] }) {
  const [file, setFile] = useState<File | null>(null);
  const [slots, setSlots] = useState<PlacementSlot[]>(["home"]);
  const [linkUrl, setLinkUrl] = useState("");
  const [startsOn, setStartsOn] = useState(today());
  const [endsOn, setEndsOn] = useState("");
  const [kidSafe, setKidSafe] = useState(true);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const toggle = (k: PlacementSlot) => setSlots((cur) => (cur.includes(k) ? cur.filter((x) => x !== k) : [...cur, k]));

  async function addBanner(e: FormEvent) {
    e.preventDefault();
    setMessage(null);
    if (!file) return setMessage("Choose a banner image.");
    if (!file.type.startsWith("image/") || file.size > 2 * 1024 * 1024) return setMessage("Use an image under 2 MB.");
    if (slots.length === 0) return setMessage("Choose at least one place to show it.");
    if (!endsOn || endsOn < startsOn) return setMessage("Choose an end date after the start date.");
    if (linkUrl && !linkUrl.startsWith("https://")) return setMessage("The link must start with https://");
    setBusy(true);
    try {
      const path = `orgs/${orgId}/sponsors/${sponsor.id}/${Date.now()}-${file.name.replace(/[^A-Za-z0-9._-]/g, "_")}`;
      const uploaded = await uploadBytes(ref(storage, path), file, { contentType: file.type });
      const imageUrl = await getDownloadURL(uploaded.ref);
      await Promise.all(
        slots.map((slot) =>
          addDoc(collection(db, "sponsorPlacements"), { orgId, sponsorId: sponsor.id, slot, imageUrl, ...(linkUrl ? { linkUrl } : {}), startsOn, endsOn, kidSafe }),
        ),
      );
      setFile(null);
      setMessage("Banner added.");
    } catch (err) {
      setMessage(errorMessage(err, "Upload failed."));
    } finally {
      setBusy(false);
    }
  }

  const now = today();
  return (
    <div className="panel">
      <div className="row-between">
        <h2>{sponsor.name} {!sponsor.active && <span className="pill suspended">paused</span>}</h2>
        <button onClick={() => updateDoc(doc(db, "sponsors", sponsor.id), { active: !sponsor.active })}>{sponsor.active ? "Pause" : "Resume"}</button>
      </div>
      {placements.length > 0 && (
        <table>
          <thead><tr><th>Banner</th><th>Where</th><th>Dates</th><th>Kid-safe</th><th /></tr></thead>
          <tbody>
            {placements.map((p) => (
              <tr key={p.id}>
                <td><img src={p.imageUrl} alt={`${sponsor.name} banner`} className="banner-thumb" /></td>
                <td>{SLOTS.find((s) => s.key === p.slot)?.label}</td>
                <td>
                  {p.startsOn} to {p.endsOn}
                  {p.endsOn < now ? <div className="muted">ended</div> : p.startsOn > now ? <div className="muted">scheduled</div> : null}
                </td>
                <td>{p.kidSafe ? "Yes" : "No"}</td>
                <td><button onClick={() => deleteDoc(doc(db, "sponsorPlacements", p.id))}>Remove</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <form className="card wide" onSubmit={addBanner}>
        <strong>Add a banner</strong>
        <input type="file" accept="image/*" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        <fieldset>
          <legend>Show it on</legend>
          {SLOTS.map((s) => (
            <label key={s.key} className="inline"><input type="checkbox" checked={slots.includes(s.key)} onChange={() => toggle(s.key)} /> {s.label}</label>
          ))}
        </fieldset>
        <label>Link when tapped (optional) <input type="url" value={linkUrl} onChange={(e) => setLinkUrl(e.target.value)} placeholder="https://" /></label>
        <label>From <input type="date" value={startsOn} onChange={(e) => setStartsOn(e.target.value)} /></label>
        <label>To <input type="date" value={endsOn} onChange={(e) => setEndsOn(e.target.value)} /></label>
        <label className="inline"><input type="checkbox" checked={kidSafe} onChange={(e) => setKidSafe(e.target.checked)} /> Kid-safe (can show on kids training screens)</label>
        <button type="submit" disabled={busy}>Upload banner</button>
        {message && <p>{message}</p>}
      </form>
    </div>
  );
}
