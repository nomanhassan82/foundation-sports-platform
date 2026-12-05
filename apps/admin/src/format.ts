export const TZ = "America/Edmonton";

export const fmtDateTime = (iso: string) =>
  new Date(iso).toLocaleString("en-CA", { timeZone: TZ, weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

export const fmtDate = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { timeZone: TZ, month: "short", day: "numeric", year: "numeric" });

export const cad = (n: number) => n.toLocaleString("en-CA", { style: "currency", currency: "CAD", maximumFractionDigits: 0 });

export const errorMessage = (err: unknown, fallback: string) => (err instanceof Error && err.message ? err.message : fallback);

/** Monday 00:00 of the current week in Calgary, as an ISO string (approximate to the hour). */
export function startOfWeekIso(now = new Date()): string {
  const local = new Date(now.toLocaleString("en-US", { timeZone: TZ }));
  const day = (local.getDay() + 6) % 7; // Monday = 0
  const offset = now.getTime() - local.getTime();
  local.setHours(0, 0, 0, 0);
  local.setDate(local.getDate() - day);
  return new Date(local.getTime() + offset).toISOString();
}
