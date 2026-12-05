import { collection, doc, onSnapshot, orderBy, query, updateDoc } from "firebase/firestore";
import { useEffect, useState } from "react";
import type { Organization, OrgStatus } from "@fsp/shared";
import { db } from "../firebase";

const ORDER: Record<OrgStatus, number> = { pending: 0, active: 1, suspended: 2 };

/** Platform admins only: approve, suspend or reactivate organizations. */
export function Organizations() {
  const [orgs, setOrgs] = useState<Organization[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(
    () =>
      onSnapshot(query(collection(db, "organizations"), orderBy("createdAt", "desc")), (snap) =>
        setOrgs(snap.docs.map((d) => ({ ...(d.data() as Organization), id: d.id })).sort((a, b) => ORDER[a.status] - ORDER[b.status])),
      ),
    [],
  );

  async function setStatus(o: Organization, status: OrgStatus) {
    setError(null);
    try {
      await updateDoc(doc(db, "organizations", o.id), {
        status,
        ...(status === "active" && !o.approvedAt ? { approvedAt: new Date().toISOString() } : {}),
      });
    } catch {
      setError(`Could not update ${o.name}.`);
    }
  }

  return (
    <section>
      <h1>All organizations</h1>
      {error && <p className="error">{error}</p>}
      <table>
        <thead><tr><th>Name</th><th>City</th><th>Sports</th><th>Registered</th><th>Status</th><th /></tr></thead>
        <tbody>
          {orgs.map((o) => (
            <tr key={o.id}>
              <td>{o.name}</td>
              <td>{o.city}</td>
              <td>{o.sports.join(", ")}</td>
              <td>{o.createdAt.slice(0, 10)}</td>
              <td><span className={`pill ${o.status}`}>{o.status}</span></td>
              <td>
                {o.status === "pending" && <button onClick={() => setStatus(o, "active")}>Approve</button>}
                {o.status === "active" && <button onClick={() => setStatus(o, "suspended")}>Suspend</button>}
                {o.status === "suspended" && <button onClick={() => setStatus(o, "active")}>Reactivate</button>}
              </td>
            </tr>
          ))}
          {orgs.length === 0 && <tr><td colSpan={6}>No organizations yet.</td></tr>}
        </tbody>
      </table>
    </section>
  );
}
