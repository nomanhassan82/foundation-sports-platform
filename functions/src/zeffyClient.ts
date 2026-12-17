// Minimal read-only client for Zeffy's REST API (https://api.zeffy.com/api/v1).
// The API key lives only in Secret Manager (ZEFFY_API_KEY) and is read at runtime.

import { readZeffyList } from "./domain/zeffy";

const BASE = "https://api.zeffy.com/api/v1";

export class ZeffyApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

async function get(apiKey: string, path: string, query: Record<string, string | number> = {}): Promise<unknown> {
  const url = new URL(BASE + path);
  for (const [k, v] of Object.entries(query)) url.searchParams.set(k, String(v));
  const res = await fetch(url, { headers: { Authorization: `Bearer ${apiKey}`, Accept: "application/json" } });
  if (!res.ok) throw new ZeffyApiError(res.status, `Zeffy ${path} returned ${res.status}`);
  return res.json();
}

/** One payment by id, or null if Zeffy doesn't know it (404). */
export async function getZeffyPayment(apiKey: string, id: string): Promise<unknown | null> {
  try {
    return await get(apiKey, `/payments/${encodeURIComponent(id)}`);
  } catch (err) {
    if (err instanceof ZeffyApiError && err.status === 404) return null;
    throw err;
  }
}

/** All succeeded payments created since `sinceSeconds` (Unix time), at most `maxPages` pages of 100. */
export async function listRecentZeffyPayments(apiKey: string, sinceSeconds: number, maxPages = 10): Promise<unknown[]> {
  const out: unknown[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < maxPages; page++) {
    const query: Record<string, string | number> = { limit: 100, status: "succeeded", "created[gte]": sinceSeconds };
    if (cursor) query.starting_after = cursor;
    const { items, nextCursor } = readZeffyList(await get(apiKey, "/payments", query));
    out.push(...items);
    if (!nextCursor) break;
    cursor = nextCursor;
  }
  return out;
}
