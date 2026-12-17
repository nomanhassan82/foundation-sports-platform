import { collection, onSnapshot, orderBy, query, where } from "firebase/firestore";
import { httpsCallable } from "firebase/functions";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { balanceOf, formatCents, toCents, type CreditLedgerEntry, type Membership } from "@fsp/shared";
import { db, functions } from "../firebase";
import { errorMessage, fmtDate } from "../format";

const adjustWallet = httpsCallable<{ orgId: string; userId: string; amountCents: number; note: string }, { ok: boolean }>(functions, "adjustWallet");

const REASONS: Record<string, string> = {
  topup: "Top-up",
  booking: "Drop-in",
  season: "Season",
  refund: "Refund",
  admin_adjust: "Admin change",
  purchase: "Old credit pack",
};

/** "+$70", "-$14"; old credit entries (before the wallet) show their credit count. */
const entryAmount = (e: CreditLedgerEntry) =>
  typeof e.amountCents === "number" ? `${e.amountCents > 0 ? "+" : ""}${formatCents(e.amountCents)}` : `${e.amount ?? 0} credits (old, not counted)`;

/**
 * Households that joined (one account holder each; their family books under
 * them), their wallet balances and history, and manual wallet adjustments,
 * e.g. after refunding unused money in Zeffy or refunding a season.
 */
export function Members({ orgId }: { orgId: string }) {
  const [members, setMembers] = useState<Membership[]>([]);
  const [ledger, setLedger] = useState<CreditLedgerEntry[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [search, setSearch] = useState("");

  useEffect(
    () =>
      onSnapshot(query(collection(db, "memberships"), where("orgId", "==", orgId)), (snap) =>
        setMembers(snap.docs.map((d) => d.data() as Membership).sort((a, b) => a.displayName.localeCompare(b.displayName))),
      ),
    [orgId],
  );
  useEffect(
    () =>
      onSnapshot(query(collection(db, "creditLedger"), where("orgId", "==", orgId), orderBy("createdAt", "desc")), (snap) =>
        setLedger(snap.docs.map((d) => ({ ...(d.data() as CreditLedgerEntry), id: d.id }))),
      ),
    [orgId],
  );

  const visible = members.filter((m) => m.displayName.toLowerCase().includes(search.trim().toLowerCase()));
  const balances = useMemo(() => Object.fromEntries(members.map((m) => [m.userId, balanceOf(ledger, m.userId, orgId)])), [members, ledger, orgId]);
  const person = members.find((m) => m.userId === selected);

  return (
    <section>
      <h1>Members & wallets</h1>
      <input placeholder="Search members" value={search} onChange={(e) => setSearch(e.target.value)} />
      <table>
        <thead><tr><th>Account holder</th><th>Role</th><th>Joined</th><th>Wallet</th><th /></tr></thead>
        <tbody>
          {visible.map((m) => (
            <tr key={m.userId}>
              <td>{m.displayName}</td>
              <td>{m.role}</td>
              <td>{fmtDate(m.joinedAt)}</td>
              <td>{formatCents(balances[m.userId] ?? 0)}</td>
              <td><button onClick={() => setSelected(m.userId)}>History & adjust</button></td>
            </tr>
          ))}
          {visible.length === 0 && <tr><td colSpan={5}>No members yet.</td></tr>}
        </tbody>
      </table>

      {person && (
        <MemberCredits
          key={person.userId}
          orgId={orgId}
          member={person}
          balance={balances[person.userId] ?? 0}
          entries={ledger.filter((e) => e.userId === person.userId)}
          onClose={() => setSelected(null)}
        />
      )}
    </section>
  );
}

function MemberCredits({ orgId, member, balance, entries, onClose }: {
  orgId: string;
  member: Membership;
  balance: number;
  entries: CreditLedgerEntry[];
  onClose: () => void;
}) {
  const [amount, setAmount] = useState(0);
  const [note, setNote] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMessage(null);
    try {
      await adjustWallet({ orgId, userId: member.userId, amountCents: toCents(amount), note });
      setMessage("Wallet updated.");
      setAmount(0);
      setNote("");
    } catch (err) {
      setMessage(errorMessage(err, "Could not update the wallet."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="panel">
      <div className="row-between">
        <h2>{member.displayName} · {formatCents(balance)} in wallet</h2>
        <button onClick={onClose}>Close</button>
      </div>
      <table>
        <thead><tr><th>Date</th><th>What</th><th>Amount</th><th>Note</th></tr></thead>
        <tbody>
          {entries.map((e) => (
            <tr key={e.id}>
              <td>{fmtDate(e.createdAt)}</td>
              <td>{REASONS[e.reason] ?? e.reason}</td>
              <td>{entryAmount(e)}</td>
              <td>{e.note ?? ""}</td>
            </tr>
          ))}
          {entries.length === 0 && <tr><td colSpan={4}>No wallet history yet.</td></tr>}
        </tbody>
      </table>
      <form className="card wide" onSubmit={submit}>
        <strong>Adjust wallet</strong>
        <label>Change in CAD (negative removes) <input type="number" value={amount} onChange={(e) => setAmount(Number(e.target.value))} min={-1000} max={1000} step="0.01" /></label>
        <input placeholder="Reason, e.g. refunded $30 in Zeffy" value={note} onChange={(e) => setNote(e.target.value)} required minLength={3} />
        <button type="submit" disabled={busy || amount === 0}>Save</button>
        {message && <p>{message}</p>}
      </form>
    </div>
  );
}
