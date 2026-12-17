import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { parseZeffyEvent, readZeffyList, readZeffyPayment, verifyZeffySignature } from "../src/domain/zeffy";

const SECRET = "whsec_test_only_not_real";
const sign = (t: number, body: string, secret = SECRET) => createHmac("sha256", secret).update(`${t}.${body}`).digest("hex");

describe("verifyZeffySignature", () => {
  const body = JSON.stringify({ type: "payment.completed", data: { id: "pay_1" } });
  const now = 1_800_000_000;

  it("accepts a valid signature", () => {
    expect(verifyZeffySignature(`t=${now},v1=${sign(now, body)}`, Buffer.from(body), SECRET, now)).toBe(true);
  });

  it("accepts any matching v1 (secret rotation)", () => {
    expect(verifyZeffySignature(`t=${now},v1=${sign(now, body, "old")},v1=${sign(now, body)}`, body, SECRET, now)).toBe(true);
  });

  it("rejects a wrong secret, a changed body, an old timestamp and malformed headers", () => {
    expect(verifyZeffySignature(`t=${now},v1=${sign(now, body, "other")}`, body, SECRET, now)).toBe(false);
    expect(verifyZeffySignature(`t=${now},v1=${sign(now, body)}`, body + " ", SECRET, now)).toBe(false);
    expect(verifyZeffySignature(`t=${now},v1=${sign(now, body)}`, body, SECRET, now + 301)).toBe(false);
    expect(verifyZeffySignature(undefined, body, SECRET, now)).toBe(false);
    expect(verifyZeffySignature(`v1=${sign(now, body)}`, body, SECRET, now)).toBe(false);
    expect(verifyZeffySignature(`t=${now},v1=zz`, body, SECRET, now)).toBe(false);
    expect(verifyZeffySignature(`t=${now},v1=${sign(now, body)}`, body, "", now)).toBe(false);
  });
});

describe("parseZeffyEvent", () => {
  it("finds the payment id in full and id-only events", () => {
    expect(parseZeffyEvent({ type: "payment.completed", data: { id: "pay_1", amount: 7000 } })).toEqual({ type: "payment.completed", paymentId: "pay_1" });
    expect(parseZeffyEvent({ type: "payment.updated", data: { object: { id: "pay_2" } } })).toEqual({ type: "payment.updated", paymentId: "pay_2" });
    expect(parseZeffyEvent({ type: "payment.deleted", data: "pay_3" })).toEqual({ type: "payment.deleted", paymentId: "pay_3" });
  });

  it("ignores non-payment events and bodies without an id", () => {
    expect(parseZeffyEvent({ type: "contact.created", data: { id: "c1" } })).toBeNull();
    expect(parseZeffyEvent({ type: "payment.completed", data: {} })).toBeNull();
    expect(parseZeffyEvent("nope")).toBeNull();
  });
});

describe("readZeffyPayment", () => {
  const payment = {
    id: "pay_123",
    status: "succeeded",
    amount: 7000,
    currency: "CAD",
    campaign_id: "camp_1",
    created: 1_800_000_000,
    line_items: [{ answers: [{ question: "Player reference", answer: "u1:o1:pack:p5" }] }],
  };

  it("reads amount in cents, the campaign and the nested player reference", () => {
    expect(readZeffyPayment(payment)).toEqual({
      id: "pay_123",
      status: "succeeded",
      amountCad: 70,
      currency: "cad",
      campaignId: "camp_1",
      createdAt: new Date(1_800_000_000 * 1000).toISOString(),
      refunded: false,
      reference: { userId: "u1", orgId: "o1", kind: "pack", itemId: "p5" },
    });
  });

  it("reads family member and donation references", () => {
    const season = readZeffyPayment({ ...payment, line_items: [], custom: "u1:o1:season:s1:m1" });
    expect(season?.reference).toEqual({ userId: "u1", orgId: "o1", kind: "season", itemId: "s1", memberId: "m1" });
    const donation = readZeffyPayment({ ...payment, line_items: [], note: "u1:o1:donation:general" });
    expect(donation?.reference?.kind).toBe("donation");
  });

  it("detects refunds and missing references", () => {
    expect(readZeffyPayment({ ...payment, refunds: [{ amount: 7000 }] })?.refunded).toBe(true);
    expect(readZeffyPayment({ ...payment, refund: null, refund_status: "none" })?.refunded).toBe(false);
    expect(readZeffyPayment({ ...payment, line_items: [] })?.reference).toBeNull();
  });

  it("rejects payments with no id or amount", () => {
    expect(readZeffyPayment({ ...payment, id: undefined })).toBeNull();
    expect(readZeffyPayment({ ...payment, amount: undefined })).toBeNull();
  });
});

describe("readZeffyList", () => {
  it("returns items and the next cursor only when there are more", () => {
    expect(readZeffyList({ data: [{ id: "a" }], has_more: true, next_cursor: "a" })).toEqual({ items: [{ id: "a" }], nextCursor: "a" });
    expect(readZeffyList({ data: [], has_more: false, next_cursor: "x" })).toEqual({ items: [], nextCursor: null });
  });
});

describe("describeShape", () => {
  it("lists field types and keeps only amount-like values", async () => {
    const { describeShape } = await import("../src/domain/zeffy");
    const shape = describeShape({ id: "p1", amount: 300, buyer: { email: "a@b.c" }, line_items: [{ answers: [{ answer: "secret" }] }] });
    expect(shape).toEqual({ id: "string", amount: "number:300", "buyer.email": "string", line_items: "array(1)", "line_items[0].answers": "array(1)", "line_items[0].answers[0].answer": "string" });
  });
});
