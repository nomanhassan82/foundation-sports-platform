import { onSchedule } from "firebase-functions/v2/scheduler";
import type { Session, SessionSeries } from "@fsp/shared";
import { occurrences, ORG_TIME_ZONE, sessionId } from "./domain/schedule";
import { db, REGION } from "./firebase";

const DAYS_AHEAD = 21;

/** Every night, creates the next three weeks of sessions from each series. Safe to re-run. */
export const generateSessions = onSchedule({ schedule: "every day 02:00", timeZone: ORG_TIME_ZONE, region: REGION }, async () => {
  const today = new Date().toLocaleDateString("en-CA", { timeZone: ORG_TIME_ZONE }); // YYYY-MM-DD
  const seriesSnap = await db.collection("sessionSeries").get();
  const writer = db.bulkWriter();
  for (const doc of seriesSnap.docs) {
    const series = { ...(doc.data() as SessionSeries), id: doc.id };
    for (const startsAt of occurrences(series, today, DAYS_AHEAD)) {
      const id = sessionId(series.id, startsAt);
      const session: Session = {
        id,
        orgId: series.orgId,
        seriesId: series.id,
        type: series.type,
        sport: series.sport,
        title: series.title,
        startsAt,
        capacity: series.capacity,
        bookedCount: 0,
        status: "scheduled",
      };
      // create() fails if the session exists, which keeps existing bookings intact.
      writer.create(db.doc(`sessions/${id}`), session).catch(() => undefined);
    }
  }
  await writer.close();
});
