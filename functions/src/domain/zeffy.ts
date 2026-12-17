// Zeffy webhook parsing.
//
// Zeffy sends a POST with event type `payment.completed` and the full payment
// details. The exact JSON shape must be confirmed against a real webhook from
// the pilot org's Zeffy account: this parser looks for the player reference in
// the form's custom-question answers and in a few likely field names, and
// rejects anything it cannot match.

import { parsePlayerReference, type PlayerReference } from "@fsp/shared";

export interface ParsedZeffyPayment {
  providerPaymentId: string;
  amountCad: number;
  reference: PlayerReference;
}

type Json = Record<string, unknown>;

const isObj = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);

/** Finds the first string anywhere in `value` that parses as a player reference. */
function findReference(value: unknown, depth = 0): PlayerReference | null {
  if (depth > 6) return null;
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

/** Amount in dollars. Accepts cents (integer `amount_cents`) or dollars (`amount`). */
function amountOf(p: Json): number | null {
  if (typeof p.amount_cents === "number") return p.amount_cents / 100;
  if (typeof p.amount === "number") return p.amount;
  if (typeof p.amount === "string" && !Number.isNaN(Number(p.amount))) return Number(p.amount);
  return null;
}

export type ZeffyParseResult =
  | { ok: true; payment: ParsedZeffyPayment }
  | { ok: false; reason: "ignored_event" | "not_succeeded" | "missing_id" | "missing_amount" | "missing_reference" };

export function parseZeffyWebhook(body: unknown): ZeffyParseResult {
  if (!isObj(body)) return { ok: false, reason: "missing_id" };
  const type = body.type ?? body.event;
  if (type !== undefined && type !== "payment.completed") return { ok: false, reason: "ignored_event" };
  const p = isObj(body.data) ? (isObj(body.data.object) ? body.data.object : body.data) : body;

  if (typeof p.status === "string" && p.status !== "succeeded") return { ok: false, reason: "not_succeeded" };
  const id = typeof p.id === "string" ? p.id : null;
  if (!id) return { ok: false, reason: "missing_id" };
  const amount = amountOf(p);
  if (amount === null) return { ok: false, reason: "missing_amount" };
  const reference = findReference(p);
  if (!reference) return { ok: false, reason: "missing_reference" };
  return { ok: true, payment: { providerPaymentId: id, amountCad: amount, reference } };
}
