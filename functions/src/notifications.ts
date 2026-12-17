import { logger } from "firebase-functions";
import { onDocumentWritten } from "firebase-functions/v2/firestore";
import type { Booking, Session, User } from "@fsp/shared";
import { db, messaging, REGION } from "./firebase";

/** Every booking change sends a push to the account holder (the agreed MVP rule). */
export const notifyBookingChange = onDocumentWritten({ document: "bookings/{bookingId}", region: REGION }, async (event) => {
  const before = event.data?.before.data() as Booking | undefined;
  const after = event.data?.after.data() as Booking | undefined;
  const booking = after ?? before;
  if (!booking || before?.status === after?.status) return;

  const [userSnap, sessionSnap] = await Promise.all([
    db.doc(`users/${booking.userId}`).get(),
    db.doc(`sessions/${booking.sessionId}`).get(),
  ]);
  const tokens = (userSnap.data() as User | undefined)?.pushTokens ?? [];
  if (tokens.length === 0) return;
  const session = sessionSnap.data() as Session | undefined;

  const when = session
    ? new Date(session.startsAt).toLocaleString("en-CA", { timeZone: "America/Edmonton", dateStyle: "medium", timeStyle: "short" })
    : "";
  const who = booking.memberId ? `${booking.displayName} is` : "You're";
  const title = after?.status === "confirmed" ? "Booking confirmed" : "Booking cancelled";
  const body = after?.status === "confirmed"
    ? `${who} booked for ${session?.title ?? "a session"} on ${when}.`
    : `${session?.title ?? "Session"} on ${when} was cancelled.`;

  const result = await messaging.sendEachForMulticast({ tokens, notification: { title, body }, data: { sessionId: booking.sessionId } });
  if (result.failureCount > 0) logger.warn("Some pushes failed", { failures: result.failureCount });
});
