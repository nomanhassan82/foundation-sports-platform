import { describe, expect, it } from "vitest";
import { balanceOf, canCancel, checkBooking, encodePlayerReference, parsePlayerReference } from "./rules";

const now = new Date("2026-12-10T12:00:00Z");
const session = { status: "scheduled" as const, startsAt: "2026-12-12T01:00:00Z", capacity: 2, bookedCount: 1 };

describe("balanceOf", () => {
  it("sums only this user's entries in this org", () => {
    const entries = [
      { userId: "u1", orgId: "o1", amount: 10 },
      { userId: "u1", orgId: "o1", amount: -1 },
      { userId: "u1", orgId: "o2", amount: 5 },
      { userId: "u2", orgId: "o1", amount: 5 },
    ];
    expect(balanceOf(entries, "u1", "o1")).toBe(9);
    expect(balanceOf(entries, "u3", "o1")).toBe(0);
  });
});

describe("checkBooking", () => {
  it("allows a booking with credits and a free slot", () => {
    expect(checkBooking({ session, balance: 1, alreadyBooked: false, now })).toEqual({ ok: true });
  });
  it("rejects when full, out of credits, already booked, started or cancelled", () => {
    expect(checkBooking({ session: { ...session, bookedCount: 2 }, balance: 3, alreadyBooked: false, now })).toEqual({ ok: false, reason: "full" });
    expect(checkBooking({ session, balance: 0, alreadyBooked: false, now })).toEqual({ ok: false, reason: "no_credits" });
    expect(checkBooking({ session, balance: 3, alreadyBooked: true, now })).toEqual({ ok: false, reason: "already_booked" });
    expect(checkBooking({ session: { ...session, startsAt: "2026-12-10T11:00:00Z" }, balance: 3, alreadyBooked: false, now })).toEqual({ ok: false, reason: "session_started" });
    expect(checkBooking({ session: { ...session, status: "cancelled" }, balance: 3, alreadyBooked: false, now })).toEqual({ ok: false, reason: "session_not_open" });
  });
});

describe("canCancel", () => {
  it("allows cancelling more than 24h before the start", () => {
    expect(canCancel("2026-12-11T12:00:01Z", now)).toBe(true);
    expect(canCancel("2026-12-11T12:00:00Z", now)).toBe(false);
    expect(canCancel("2026-12-11T00:00:00Z", now)).toBe(false);
  });
  it("respects an org's own window", () => {
    expect(canCancel("2026-12-10T15:00:00Z", now, 2)).toBe(true);
  });
});

describe("player reference", () => {
  it("round-trips pack and season references", () => {
    const pack = { userId: "u1", orgId: "o1", kind: "pack" as const, itemId: "p10" };
    const season = { userId: "u1", orgId: "o1", kind: "season" as const, itemId: "s1", kidId: "k1" };
    expect(parsePlayerReference(encodePlayerReference(pack))).toEqual(pack);
    expect(parsePlayerReference(encodePlayerReference(season))).toEqual(season);
  });
  it("rejects malformed references", () => {
    for (const bad of [undefined, "", "u1:o1", "u1:o1:gift:x", "u1:o1:pack:bad id", "a:b:pack:c:d:e"]) {
      expect(parsePlayerReference(bad)).toBeNull();
    }
  });
});
