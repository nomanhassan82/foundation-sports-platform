// Zeffy webhook and payment parsing. Pure functions, no Firebase or network.
//
// What we rely on (Zeffy API docs, Dec 2026):
// - Webhook: POST with `Zeffy-Signature: t=<unix seconds>,v1=<hex>` where v1 is
//   HMAC-SHA256 of "<t>.<raw body>" with the webhook signing secret (whsec_...).
//   Events: payment.created / payment.completed carry the payment,
//   payment.updated / payment.deleted may carry only its id.
// - We never trust the webhook body for money: the payment is re-read from
//   GET https://api.zeffy.com/api/v1/payments/{id} with the API key.
// - Payment amounts are integer cents.
//
// The player reference ("<userId>:<orgId>:<kind>:<itemId>[:<memberId>]") is
// the answer to a "Player reference" question on the Zeffy form. We look for it
// anywhere in the payment object, so the exact answers field name doesn't matter.
// Confirm all of this against the first real staging payment.

import { createHmac, timingSafeEqual } from "node:crypto";
import { parsePlayerReference, type PlayerReference } from "@fsp/shared";

type Json = Record<string, unknown>;
const isObj = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);

export const SIGNATURE_TOLERANCE_SECONDS = 5 * 60;

/** Checks a `Zeffy-Signature` header against the raw request body. Accepts several v1 values (secret rotation). */
export function verifyZeffySignature(
  header: string | undefined,
  rawBody: Buffer | string,
  secret: string,
  nowSeconds = Math.floor(Date.now() / 1000),
): boolean {
  if (!header || !secret) return false;
  let t: string | undefined;
  const signatures: string[] = [];
  for (const part of header.split(",")) {
    const [k, v] = part.trim().split("=", 2);
    if (k === "t") t = v;
    else if (k === "v1" && v) signatures.push(v);
  }
  if (!t || !/^\d+$/.test(t) || signatures.length === 0) return false;
  if (Math.abs(nowSeconds - Number(t)) > SIGNATURE_TOLERANCE_SECONDS) return false;
  const expected = createHmac("sha256", secret).update(`${t}.`).update(rawBody).digest();
  return signatures.some((sig) => {
    if (!/^[0-9a-f]+$/i.test(sig)) return false;
    const given = Buffer.from(sig, "hex");
    return given.length === expected.length && timingSafeEqual(given, expected);
  });
}

export type ZeffyEvent = { type: string; paymentId: string };

/** Event type and payment id from a webhook body. */
export function parseZeffyEvent(body: unknown): ZeffyEvent | null {
  if (!isObj(body)) return null;
  const type = typeof body.type === "string" ? body.type : typeof body.event === "string" ? body.event : null;
  if (!type || !type.startsWith("payment.")) return null;
  const candidates = [body.data, isObj(body.data) ? body.data.object : undefined, isObj(body.data) ? body.data.payment : undefined, body.payment];
  for (const c of candidates) {
    if (isObj(c) && typeof c.id === "string" && c.id) return { type, paymentId: c.id };
  }
  if (typeof body.data === "string" && body.data) return { type, paymentId: body.data };
  if (isObj(body.data) && typeof body.data.payment_id === "string") return { type, paymentId: body.data.payment_id };
  return null;
}

/** Finds the first string anywhere in `value` that parses as a player reference. */
export function findReference(value: unknown, depth = 0): PlayerReference | null {
  if (depth > 8) return null;
  if (typeof value === "string") return parsePlayerReference(value);
  if (Array.isArray(value)) {
    for (const v of value) {
      const r = findReference(v, depth + 1);
      if (r) return r;
    }
    return null;
  }
  if (isObj(value)) {
    for (const v of Object.values(value)) {
      const r = findReference(v, depth + 1);
      if (r) return r;
    }
  }
  return null;
}

export interface ZeffyPayment {
  id: string;
  status: string;
  /** Dollars, from integer cents. */
  amountCad: number;
  currency: string;
  campaignId?: string;
  createdAt?: string;
  refunded: boolean;
  reference: PlayerReference | null;
}

function cents(p: Json): number | null {
  const raw = p.amount_cents ?? p.amount;
  const n = typeof raw === "number" ? raw : typeof raw === "string" && raw.trim() !== "" ? Number(raw) : NaN;
  return Number.isFinite(n) ? n : null;
}

function refunded(p: Json): boolean {
  if (typeof p.refund_status === "string" && /refund/i.test(p.refund_status)) return true;
  if (isObj(p.refund)) return true;
  if (Array.isArray(p.refunds) && p.refunds.length > 0) return true;
  return p.status === "refunded";
}

function createdIso(p: Json): string | undefined {
  const c = p.created ?? p.created_at ?? p.createdAt;
  if (typeof c === "number") return new Date(c * 1000).toISOString();
  if (typeof c === "string" && !Number.isNaN(Date.parse(c))) return new Date(c).toISOString();
  return undefined;
}

/** Normalises a payment object from Zeffy's API. Returns null if it has no id or amount. */
export function readZeffyPayment(raw: unknown): ZeffyPayment | null {
  if (!isObj(raw)) return null;
  const p = isObj(raw.data) && typeof raw.id !== "string" ? raw.data : raw;
  const id = typeof p.id === "string" ? p.id : null;
  const amount = cents(p);
  if (!id || amount === null) return null;
  const campaign = p.campaign_id ?? p.campaignId ?? (isObj(p.campaign) ? p.campaign.id : undefined);
  return {
    id,
    status: typeof p.status === "string" ? p.status : "unknown",
    amountCad: Math.round(amount) / 100,
    currency: typeof p.currency === "string" ? p.currency.toLowerCase() : "cad",
    ...(typeof campaign === "string" ? { campaignId: campaign } : {}),
    ...(createdIso(p) ? { createdAt: createdIso(p) } : {}),
    refunded: refunded(p),
    reference: findReference(p),
  };
}

/** Zeffy list responses: { data: [...], has_more, next_cursor }. */
export function readZeffyList(raw: unknown): { items: unknown[]; nextCursor: string | null } {
  if (!isObj(raw)) return { items: [], nextCursor: null };
  const items = Array.isArray(raw.data) ? raw.data : [];
  const next = raw.has_more === true && typeof raw.next_cursor === "string" ? raw.next_cursor : null;
  return { items, nextCursor: next };
}

/**
 * Field paths of a payment with value types only (no names, emails or answers),
 * plus the raw values of amount, status and currency fields. Logged when a
 * payment needs review, so the parser can be matched to Zeffy's real shape.
 */
export function describeShape(value: unknown, path = "", out: Record<string, string> = {}, depth = 0): Record<string, string> {
  if (depth > 6 || Object.keys(out).length > 150) return out;
  if (Array.isArray(value)) {
    out[path || "$"] = `array(${value.length})`;
    if (value.length > 0) describeShape(value[0], `${path}[0]`, out, depth + 1);
    return out;
  }
  if (isObj(value)) {
    for (const [k, v] of Object.entries(value)) describeShape(v, path ? `${path}.${k}` : k, out, depth + 1);
    return out;
  }
  const key = path.split(".").pop() ?? "";
  const safe = /amount|total|price|status|currency|quantity|fee|tip|type/i.test(key) && (typeof value === "number" || (typeof value === "string" && value.length <= 20));
  out[path] = safe ? `${typeof value}:${String(value)}` : value === null ? "null" : typeof value;
  return out;
}
