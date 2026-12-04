import { collection, limit, onSnapshot, orderBy, query, where } from "firebase/firestore";
import { useEffect, useState } from "react";
import type { Session } from "@fsp/shared";
import { db } from "../firebase";

const fmt = (iso: string) =>
  new Date(iso).toLocaleString("en-CA", { timeZone: "America/Edmonton", weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

/** Upcoming sessions with booked vs capacity, updating live. */
export function Dashboard({ orgId }: { orgId: string }) {
  const [sessions, setSessions] = useState<Session[]>([]);

  useEffect(() => {
    const q = query(
      collection(db, "sessions"),
      where("orgId", "==", orgId),
      where("startsAt", ">=", new Date().toISOString()),
      orderBy("startsAt"),
      limit(50),
    );
    return onSnapshot(q, (snap) => setSessions(snap.docs.map((d) => ({ ...(d.data() as Session), id: d.id }))));
  }, [orgId]);

  return (
    <section>
      <h1>Upcoming sessions</h1>
      <table>
        <thead>
          <tr><th>When</th><th>Session</th><th>Type</th><th>Booked</th><th>Status</th></tr>
        </thead>
        <tbody>
          {sessions.map((s) => (
            <tr key={s.id}>
              <td>{fmt(s.startsAt)}</td>
              <td>{s.title}</td>
              <td>{s.type === "training" ? "Kids training" : "Drop-in"}</td>
              <td>{s.bookedCount} / {s.capacity}</td>
              <td>{s.status}</td>
            </tr>
          ))}
          {sessions.length === 0 && (
            <tr><td colSpan={5}>No upcoming sessions yet. Add a session series to generate them.</td></tr>
          )}
        </tbody>
      </table>
    </section>
  );
}
