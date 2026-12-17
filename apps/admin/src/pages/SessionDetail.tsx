import { collection, doc, onSnapshot, orderBy, query, updateDoc, where } from "firebase/firestore";
import { httpsCallable } from "firebase/functions";
import { useEffect, useState } from "react";
import { formatCents, type Booking, type Membership, type Session } from "@fsp/shared";
import { db, functions } from "../firebase";
import { errorMessage, fmtDateTime } from "../format";

const addToSession = httpsCallable<{ sessionId: string; userId: string; charge: boolean }, { bookingId: string }>(functions, "adminAddToSession");
const removeBooking = httpsCallable<{ bookingId: string; refund: boolean }, { ok: boolean }>(functions, "adminRemoveBooking");

/** Live roster for one session: add or remove players, change capacity, cancel the session. */
export function SessionDetail({ sessionId, orgId, onBack }: { sessionId: string; orgId: string; onBack: () => void }) {
  const [session, setSession] = useState<Session | null>(null);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [members, setMembers] = useState<Membership[]>([]);
  const [addUser, setAddUser] = useState("");
  const [charge, setCharge] = useState(true);
  const [capacity, setCapacity] = useState(0);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(
    () =>
      onSnapshot(doc(db, "sessions", sessionId), (s) => {
        const data = s.data() as Session;
        setSession(data);
        setCapacity(data.capacity);
      }),
    [sessionId],
  );
  useEffect(
    () =>
      onSnapshot(query(collection(db, "bookings"), where("sessionId", "==", sessionId), orderBy("createdAt")), (snap) =>
        setBookings(snap.docs.map((d) => d.data() as Booking)),
      ),
    [sessionId],
  );
  useEffect(
    () => onSnapshot(query(collection(db, "memberships"), where("orgId", "==", orgId)), (snap) => setMembers(snap.docs.map((d) => d.data() as Membership))),
    [orgId],
  );

  if (!session) return <p>Loading…</p>;
  const confirmed = bookings.filter((b) => b.status === "confirmed");
  const cancelled = bookings.filter((b) => b.status === "cancelled");
  const open = session.status === "scheduled";

  async function run(fn: () => Promise<unknown>, ok: string) {
    setBusy(true);
    setMessage(null);
    try {
      await fn();
      setMessage(ok);
    } catch (err) {
      setMessage(errorMessage(err, "That didn't work. Try again."));
    } finally {
      setBusy(false);
    }
  }

  const holderName = (userId: string) => members.find((m) => m.userId === userId)?.displayName ?? "";

  return (
    <section>
      <button className="link" onClick={onBack}>← Back to dashboard</button>
      <h1>{session.title}</h1>
      <p className="muted">
        {fmtDateTime(session.startsAt)} · {session.type === "training" ? "Kids training season" : "Drop-in"} ·{" "}
        <span className={`pill ${session.status}`}>{session.status}</span>
      </p>

      <h2>Roster ({confirmed.length} / {session.capacity})</h2>
      <table>
        <thead><tr><th>Player</th><th>Account holder</th><th>Booked</th><th>Paid with</th><th /></tr></thead>
        <tbody>
          {confirmed.map((b) => (
            <tr key={b.id}>
              <td>{b.displayName}</td>
              <td>{holderName(b.userId)}</td>
              <td>{fmtDateTime(b.createdAt)}</td>
              <td>{b.viaSeasonEnrolment ? "Season" : b.paidCents ? `Wallet ${formatCents(b.paidCents)}` : b.paidCents === 0 || b.creditUsed === false ? "Added free" : "1 credit (old)"}</td>
              <td>
                {open && (
                  <>
                    <button disabled={busy} onClick={() => run(() => removeBooking({ bookingId: b.id, refund: true }), `${b.displayName} removed, money returned to their wallet.`)}>Remove + refund</button>{" "}
                    <button disabled={busy} onClick={() => run(() => removeBooking({ bookingId: b.id, refund: false }), `${b.displayName} removed.`)}>Remove</button>
                  </>
                )}
              </td>
            </tr>
          ))}
          {confirmed.length === 0 && <tr><td colSpan={5}>No one is booked yet.</td></tr>}
        </tbody>
      </table>
      {cancelled.length > 0 && <p className="muted">Cancelled: {cancelled.map((b) => b.displayName).join(", ")}</p>}

      {open && (
        <>
          <h2>Add a player</h2>
          <div className="card wide">
            <select value={addUser} onChange={(e) => setAddUser(e.target.value)}>
              <option value="">Choose a member</option>
              {members.map((m) => <option key={m.userId} value={m.userId}>{m.displayName}</option>)}
            </select>
            <label className="inline"><input type="checkbox" checked={charge} onChange={(e) => setCharge(e.target.checked)} /> Charge the drop-in price to their wallet</label>
            <p className="muted">Family members book themselves through the account holder's app.</p>
            <button
              disabled={busy || !addUser}
              onClick={() => run(() => addToSession({ sessionId, userId: addUser, charge }), "Player added.")}
            >Add to session</button>
          </div>

          <h2>Session settings</h2>
          <div className="card wide">
            <label>Capacity <input type="number" min={confirmed.length} value={capacity} onChange={(e) => setCapacity(Number(e.target.value))} /></label>
            <button disabled={busy || capacity === session.capacity || capacity < confirmed.length} onClick={() => run(() => updateDoc(doc(db, "sessions", sessionId), { capacity }), "Capacity saved.")}>Save capacity</button>
            <button
              className="danger"
              disabled={busy}
              onClick={() => {
                if (window.confirm(`Cancel this session? ${confirmed.length} booked players will be notified and drop-in bookings refunded to their wallets. Season players are not refunded automatically.`)) {
                  run(() => updateDoc(doc(db, "sessions", sessionId), { status: "cancelled" }), "Session cancelled. Players are being notified and refunded.");
                }
              }}
            >Cancel session</button>
          </div>
        </>
      )}
      {message && <p>{message}</p>}
    </section>
  );
}
