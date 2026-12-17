import { collection, onSnapshot, orderBy, query, where } from "firebase/firestore";
import { httpsCallable } from "firebase/functions";
import { useEffect, useState } from "react";
import type { Membership, Payment } from "@fsp/shared";
import { db, functions } from "../firebase";
import { cad, errorMessage, fmtDateTime } from "../format";

const resolvePayment = httpsCallable<{ paymentId: string; action: "apply" | "dismiss"; credits?: number; note: string }, { ok: boolean }>(functions, "resolvePayment");

const REVIEW_REASONS: Record<string, string> = {
  amount_mismatch: "Amount paid doesn't match the pack price",
  unknown_package: "Pack not found",
  amount_or_item_mismatch: "Amount or season doesn't match",
  unknown_series: "Season not found",
  unknown_member: "Family member not found",
  unknown_user: "Player account not found",
  missing_reference: "No player reference on the Zeffy form. Find the player, add credits under Members, then dismiss",
  wrong_org: "Player reference is for another organization",
  not_cad: "Not paid in CAD",
  refunded_before_applied: "Already refunded in Zeffy",
};

const KIND_LABELS: Record<string, string> = {
  credit_pack: "Credit pack",
  season: "Training season",
  donation: "Donation",
  unknown: "Unmatched",
};

/** Payments received from Zeffy. Ones that didn't match a price wait here for an admin. */
export function Payments({ orgId }: { orgId: string }) {
  const [payments, setPayments] = useState<Payment[]>([]);
  const [members, setMembers] = useState<Record<string, string>>({});
  const [filter, setFilter] = useState<"all" | "needs_review">("all");

  useEffect(
    () =>
      onSnapshot(query(collection(db, "payments"), where("orgId", "==", orgId), orderBy("createdAt", "desc")), (snap) =>
        setPayments(snap.docs.map((d) => ({ ...(d.data() as Payment), id: d.id }))),
      ),
    [orgId],
  );
  useEffect(
    () =>
      onSnapshot(query(collection(db, "memberships"), where("orgId", "==", orgId)), (snap) =>
        setMembers(Object.fromEntries(snap.docs.map((d) => [(d.data() as Membership).userId, (d.data() as Membership).displayName]))),
      ),
    [orgId],
  );

  const review = payments.filter((p) => p.status === "needs_review");
  const shown = filter === "all" ? payments : review;

  return (
    <section>
      <h1>Payments</h1>
      <p className="muted">Payments are confirmed with Zeffy automatically (instantly, and re-checked every 30 minutes). Refunds are made in Zeffy; then adjust the player's credits under Members.</p>
      <div className="row">
        <button className={filter === "all" ? "active" : ""} onClick={() => setFilter("all")}>All ({payments.length})</button>
        <button className={filter === "needs_review" ? "active" : ""} onClick={() => setFilter("needs_review")}>Needs review ({review.length})</button>
      </div>
      <table>
        <thead><tr><th>Date</th><th>Account holder</th><th>For</th><th>Amount</th><th>Status</th><th /></tr></thead>
        <tbody>
          {shown.map((p) => <PaymentRow key={p.id} payment={p} holder={p.userId ? members[p.userId] ?? p.userId : "Unknown"} />)}
          {shown.length === 0 && <tr><td colSpan={6}>Nothing here.</td></tr>}
        </tbody>
      </table>
    </section>
  );
}

function PaymentRow({ payment: p, holder }: { payment: Payment; holder: string }) {
  const [open, setOpen] = useState(false);
  const [credits, setCredits] = useState(0);
  const [note, setNote] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function act(action: "apply" | "dismiss") {
    setBusy(true);
    setMessage(null);
    try {
      await resolvePayment({ paymentId: p.id, action, ...(credits > 0 ? { credits } : {}), note });
      setOpen(false);
    } catch (err) {
      setMessage(errorMessage(err, "Could not resolve the payment."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <tr>
        <td>{fmtDateTime(p.createdAt)}</td>
        <td>{holder}</td>
        <td>{KIND_LABELS[p.kind] ?? p.kind}</td>
        <td>{cad(p.amountCad)}</td>
        <td>
          <span className={`pill ${p.status}`}>{p.status === "needs_review" ? "needs review" : p.status}</span>
          {p.reviewReason && p.status === "needs_review" && <div className="muted">{REVIEW_REASONS[p.reviewReason] ?? p.reviewReason}</div>}
          {p.resolutionNote && <div className="muted">{p.resolutionNote}</div>}
          {p.refundedInZeffy && <div className="error">Refunded in Zeffy. Remove unused credits under Members if needed.</div>}
        </td>
        <td>{p.status === "needs_review" && <button onClick={() => setOpen(!open)}>Resolve</button>}</td>
      </tr>
      {open && (
        <tr>
          <td colSpan={6}>
            <div className="card wide">
              {p.kind === "credit_pack" && (
                <label>Credits to give (leave 0 to use the pack's credits)
                  <input type="number" min={0} max={100} value={credits} onChange={(e) => setCredits(Number(e.target.value))} />
                </label>
              )}
              <input placeholder="Note, e.g. confirmed with player, old price" value={note} onChange={(e) => setNote(e.target.value)} />
              <div className="row">
                {p.kind === "credit_pack" && p.userId && <button disabled={busy || note.trim().length < 3} onClick={() => act("apply")}>Give credits</button>}
                <button disabled={busy || note.trim().length < 3} onClick={() => act("dismiss")}>Dismiss</button>
              </div>
              {p.kind === "season" && <p className="muted">For a season, add the child to the season's sessions from the roster, then dismiss this payment.</p>}
              {message && <p className="error">{message}</p>}
            </div>
          </td>
        </tr>
      )}
    </>
  );
}
