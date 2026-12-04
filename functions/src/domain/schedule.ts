// Expands a SessionSeries into concrete session start times.
// Series times are local to the org (America/Edmonton for the pilot);
// sessions are stored in UTC.

import type { SessionSeries } from "@fsp/shared";

export const ORG_TIME_ZONE = "America/Edmonton";

/** Offset of a time zone from UTC at a given instant, in minutes. */
function offsetMinutes(at: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(at);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
  return Math.round((asUtc - at.getTime()) / 60000);
}

/** Converts a local wall-clock date and time in `timeZone` to a UTC Date. */
export function zonedToUtc(date: string, time: string, timeZone = ORG_TIME_ZONE): Date {
  const [y, m, d] = date.split("-").map(Number);
  const [hh, mm] = time.split(":").map(Number);
  const guess = Date.UTC(y, m - 1, d, hh, mm);
  const first = offsetMinutes(new Date(guess), timeZone);
  const second = offsetMinutes(new Date(guess - first * 60000), timeZone);
  return new Date(guess - second * 60000);
}

/** Local dates (YYYY-MM-DD) from `from` for `days` days, in UTC calendar math. */
function* datesFrom(from: string, days: number): Generator<string> {
  const start = Date.parse(`${from}T00:00:00Z`);
  for (let i = 0; i < days; i++) yield new Date(start + i * 86400000).toISOString().slice(0, 10);
}

/**
 * Start times (UTC ISO strings) of every occurrence of `series` whose local
 * date falls within [fromDate, fromDate + days).
 */
export function occurrences(
  series: Pick<SessionSeries, "weekdays" | "startTime" | "startsOn" | "endsOn">,
  fromDate: string,
  days: number,
  timeZone = ORG_TIME_ZONE,
): string[] {
  const out: string[] = [];
  for (const date of datesFrom(fromDate, days)) {
    if (date < series.startsOn) continue;
    if (series.endsOn && date > series.endsOn) continue;
    const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
    if (!series.weekdays.includes(weekday)) continue;
    out.push(zonedToUtc(date, series.startTime, timeZone).toISOString());
  }
  return out;
}

/** Deterministic session id, so re-running the generator never duplicates. */
export function sessionId(seriesId: string, startsAtIso: string): string {
  return `${seriesId}_${startsAtIso.replace(/[^0-9]/g, "").slice(0, 12)}`;
}
