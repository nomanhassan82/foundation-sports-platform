import { collection, getDocs, query, where } from "firebase/firestore";
import { httpsCallable } from "firebase/functions";
import { useEffect, useState, type FormEvent } from "react";
import type { Membership } from "@fsp/shared";
import { db, functions } from "../firebase";

const adjustCredits = httpsCallable<{ orgId: string; userId: string; amount: number; note: string }, { ok: boolean }>(functions, "adjustCredits");

/**
 * Households that joined (one account holder each; their family books under them)
 * and manual credit adjustments, e.g. after a refund in Zeffy.
 */
export function Members({ orgId }: { orgId: string }) {
  const [members, setMembers] = useState<Membership[]>([]);
  const [userId, setUserId] = useState("");
  const [amount, setAmount] = useState(-1);
  const [note, setNote] = useState("");
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    getDocs(query(collection(db, "memberships"), where("orgId", "==", orgId))).then((snap) =>
      setMembers(snap.docs.map((d) => d.data() as Membership)),
    );
  }, [orgId]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setMessage(null);
    try {
      await adjustCredits({ orgId, userId, amount, note });
      setMessage("Credits updated.");
      setNote("");
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Could not update credits.");
    }
  }

  return (
    <section>
      <h1>Members & credits</h1>
      <table>
        <thead><tr><th>Account holder</th><th>Role</th><th>Joined</th></tr></thead>
        <tbody>
          {members.map((m) => (
            <tr key={m.userId}><td>{m.displayName}</td><td>{m.role}</td><td>{m.joinedAt.slice(0, 10)}</td></tr>
          ))}
        </tbody>
      </table>

      <h2>Adjust credits</h2>
      <form className="card" onSubmit={submit}>
        <select value={userId} onChange={(e) => setUserId(e.target.value)} required>
          <option value="">Choose a member</option>
          {members.map((m) => <option key={m.userId} value={m.userId}>{m.displayName}</option>)}
        </select>
        <input type="number" value={amount} onChange={(e) => setAmount(Number(e.target.value))} min={-100} max={100} step={1} />
        <input placeholder="Reason, e.g. refunded 3 credits in Zeffy" value={note} onChange={(e) => setNote(e.target.value)} required />
        <button type="submit">Save</button>
        {message && <p>{message}</p>}
      </form>
    </section>
  );
}
