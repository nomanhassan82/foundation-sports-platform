import { collection, limit, onSnapshot, orderBy, query, where } from "firebase/firestore";
import { useEffect, useState } from "react";
import { summarizeSessions, type Payment, type Session, type SponsorPlacement } from "@fsp/shared";
import { db } from "../firebase";
import { cad, fmtDateTime, startOfWeekIso } from "../format";
import { SessionDetail } from "./SessionDetail";

/** This week's numbers and the upcoming sessions, updating live. Click a session for its roster. */
export function Dashboard({ orgId }: { orgId: string }) {
  const [week, setWeek] = useState<Session[]>([]);
  const [upcoming, setUpcoming] = useState<Session[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [placements, setPlacements] = useState<SponsorPlacement[]>([]);
  const [openId, setOpenId] = useState<string | null>(null);

  useEffect(() => {
    const from = startOfWeekIso();
    const to = new Date(Date.parse(from) + 7 * 86400000).toISOString();
    return onSnapshot(
      query(collection(db, "sessions"), where("orgId", "==", orgId), where("startsAt", ">=", from), where("startsAt", "<", to), orderBy("startsAt")),
      (snap) => setWeek(snap.docs.map((d) => ({ ...(d.data() as Session), id: d.id }))),
    );
  }, [orgId]);

  useEffect(
    () =>
      onSnapshot(
        query(collection(db, "sessions"), where("orgId", "==", orgId), where("startsAt", ">=", new Date().toISOString()), orderBy("startsAt"), limit(50)),
        (snap) => setUpcoming(snap.docs.map((d) => ({ ...(d.data() as Session), id: d.id }))),
      ),
    [orgId],
  );

  useEffect(() => {
    const monthStart = new Date();
    monthStart.setDate(1);
    monthStart.setHours(0, 0, 0, 0);
    return onSnapshot(
      query(collection(db, "payments"), where("orgId", "==", orgId), where("createdAt", ">=", monthStart.toISOString()), orderBy("createdAt", "desc")),
      (snap) => setPayments(snap.docs.map((d) => d.data() as Payment)),
    );
  }, [orgId]);

  useEffect(
    () => onSnapshot(query(collection(db, "sponsorPlacements"), where("orgId", "==", orgId)), (snap) => setPlacements(snap.docs.map((d) => d.data() as SponsorPlacement))),
    [orgId],
  );

  if (openId) return <SessionDetail sessionId={openId} orgId={orgId} onBack={() => setOpenId(null)} />;

  const summary = summarizeSessions(week);
  const applied = payments.filter((p) => p.status === "applied");
  const review = payments.filter((p) => p.status === "needs_review").length;
  const today = new Date().toISOString().slice(0, 10);
  const liveSponsors = new Set(placements.filter((p) => p.startsOn <= today && p.endsOn >= today).map((p) => p.sponsorId)).size;

  return (
    <section>
      <h1>Dashboard</h1>
      <div className="tiles">
        <Tile label="Sessions this week" value={String(summary.sessions)} note={summary.cancelled ? `${summary.cancelled} cancelled` : undefined} />
        <Tile label="Fill rate this week" value={`${Math.round(summary.fillRate * 100)}%`} note={`${summary.booked} of ${summary.capacity} spots`} />
        <Tile label="Sales this month" value={cad(applied.reduce((n, p) => n + p.amountCad, 0))} note={`${applied.length} payments`} />
        <Tile label="Active sponsors" value={String(liveSponsors)} />
        {review > 0 && <Tile label="Payments to review" value={String(review)} warn />}
      </div>

      <h2>Upcoming sessions</h2>
      <table>
        <thead>
          <tr><th>When</th><th>Session</th><th>Type</th><th>Booked</th><th>Status</th></tr>
        </thead>
        <tbody>
          {upcoming.map((s) => (
            <tr key={s.id} className="clickable" onClick={() => setOpenId(s.id)}>
              <td>{fmtDateTime(s.startsAt)}</td>
              <td>{s.title}</td>
              <td>{s.type === "training" ? "Kids training" : "Drop-in"}</td>
              <td>{s.bookedCount} / {s.capacity}</td>
              <td><span className={`pill ${s.status}`}>{s.status}</span></td>
            </tr>
          ))}
          {upcoming.length === 0 && (
            <tr><td colSpan={5}>No upcoming sessions yet. Add a series under "Sessions & seasons"; sessions appear after the nightly update.</td></tr>
          )}
        </tbody>
      </table>
    </section>
  );
}

function Tile({ label, value, note, warn }: { label: string; value: string; note?: string; warn?: boolean }) {
  return (
    <div className={`tile${warn ? " warn" : ""}`}>
      <div className="muted">{label}</div>
      <div className="tile-value">{value}</div>
      {note && <div className="muted">{note}</div>}
    </div>
  );
}
