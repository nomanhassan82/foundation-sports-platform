import { describe, expect, it } from "vitest";
import { parseZeffyWebhook } from "../src/domain/zeffy";

describe("parseZeffyWebhook", () => {
  const payment = {
    id: "pay_123",
    status: "succeeded",
    amount: 70,
    currency: "cad",
    answers: [{ question: "Player reference", answer: "u1:o1:pack:p5" }],
  };

  it("parses a completed payment with a player reference", () => {
    expect(parseZeffyWebhook({ type: "payment.completed", data: payment })).toEqual({
      ok: true,
      payment: { providerPaymentId: "pay_123", amountCad: 70, reference: { userId: "u1", orgId: "o1", kind: "pack", itemId: "p5" } },
    });
  });

  it("reads amounts in cents", () => {
    const r = parseZeffyWebhook({ type: "payment.completed", data: { ...payment, amount: undefined, amount_cents: 10000 } });
    expect(r.ok && r.payment.amountCad).toBe(100);
  });

  it("ignores other events, failed payments and payments without a reference", () => {
    expect(parseZeffyWebhook({ type: "payment.refunded", data: payment })).toEqual({ ok: false, reason: "ignored_event" });
    expect(parseZeffyWebhook({ type: "payment.completed", data: { ...payment, status: "failed" } })).toEqual({ ok: false, reason: "not_succeeded" });
    expect(parseZeffyWebhook({ type: "payment.completed", data: { ...payment, answers: [] } })).toEqual({ ok: false, reason: "missing_reference" });
  });
});
