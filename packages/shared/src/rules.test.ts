import { describe, expect, it } from "vitest";
import { balanceOf, canCancel, checkBooking, checkFamilyMember, encodePlayerReference, openSeasons, orgSlug, parsePlayerReference, refundsCredit, summarizeSessions } from "./rules";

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
    const season = { userId: "u1", orgId: "o1", kind: "season" as const, itemId: "s1", memberId: "k1" };
    expect(parsePlayerReference(encodePlayerReference(pack))).toEqual(pack);
    expect(parsePlayerReference(encodePlayerReference(season))).toEqual(season);
  });
  it("rejects malformed references", () => {
    for (const bad of [undefined, "", "u1:o1", "u1:o1:gift:x", "u1:o1:pack:bad id", "a:b:pack:c:d:e"]) {
      expect(parsePlayerReference(bad)).toBeNull();
    }
  });
});

describe("checkFamilyMember", () => {
  const at = new Date("2026-12-05T00:00:00Z");
  it("accepts a spouse with just a first name", () => {
    expect(checkFamilyMember({ relation: "spouse", firstName: "Sara" }, at)).toEqual({ ok: true });
  });
  it("requires a birth year for a child", () => {
    expect(checkFamilyMember({ relation: "child", firstName: "Ali" }, at).ok).toBe(false);
  });
  it("requires guardian consent for a child who may be under 13", () => {
    expect(checkFamilyMember({ relation: "child", firstName: "Ali", birthYear: 2016 }, at).ok).toBe(false);
    expect(checkFamilyMember({ relation: "child", firstName: "Ali", birthYear: 2013 }, at).ok).toBe(false);
    expect(checkFamilyMember({ relation: "child", firstName: "Ali", birthYear: 2016, guardianConsentAt: "2026-12-05T00:00:00Z" }, at)).toEqual({ ok: true });
    expect(checkFamilyMember({ relation: "child", firstName: "Ali", birthYear: 2012 }, at)).toEqual({ ok: true });
  });
  it("rejects bad input", () => {
    expect(checkFamilyMember({ relation: "cousin", firstName: "A" }, at).ok).toBe(false);
    expect(checkFamilyMember({ relation: "spouse", firstName: "  " }, at).ok).toBe(false);
    expect(checkFamilyMember({ relation: "other", firstName: "A", birthYear: 2030 }, at).ok).toBe(false);
  });
});

describe("orgSlug", () => {
  it("makes a URL-safe id", () => {
    expect(orgSlug("Calgary Racquet Club!")).toBe("calgary-racquet-club");
    expect(orgSlug("Équipe Côté")).toBe("equipe-cote");
  });
});

describe("refundsCredit", () => {
  it("refunds credit bookings only", () => {
    expect(refundsCredit({})).toBe(true);
    expect(refundsCredit({ creditUsed: true })).toBe(true);
    expect(refundsCredit({ creditUsed: false })).toBe(false);
    expect(refundsCredit({ viaSeasonEnrolment: "e1" })).toBe(false);
  });
});

describe("summarizeSessions", () => {
  it("ignores cancelled sessions in the fill rate", () => {
    expect(
      summarizeSessions([
        { status: "scheduled", bookedCount: 6, capacity: 8 },
        { status: "completed", bookedCount: 2, capacity: 8 },
        { status: "cancelled", bookedCount: 0, capacity: 8 },
      ]),
    ).toEqual({ sessions: 2, cancelled: 1, booked: 8, capacity: 16, fillRate: 0.5 });
  });
  it("handles no sessions", () => {
    expect(summarizeSessions([]).fillRate).toBe(0);
  });
});

describe("openSeasons", () => {
  const base = { type: "training", seasonPriceCad: 150, startsOn: "2027-01-05", endsOn: "2027-03-30" };
  it("keeps priced training seasons that haven't ended, soonest first", () => {
    const list = [
      { ...base, id: "later", startsOn: "2027-04-01", endsOn: "2027-06-30" },
      { ...base, id: "soon" },
      { ...base, id: "ended", endsOn: "2026-12-09" },
      { ...base, id: "lastDay", startsOn: "2026-09-01", endsOn: "2026-12-10" },
      { ...base, id: "dropin", type: "dropin" },
      { ...base, id: "noPrice", seasonPriceCad: undefined },
      { ...base, id: "noEnd", endsOn: undefined },
    ];
    expect(openSeasons(list, now).map((s) => s.id)).toEqual(["lastDay", "soon", "later"]);
  });
});
