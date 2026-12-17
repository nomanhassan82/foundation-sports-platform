import { describe, expect, it } from "vitest";
import { balanceOf, canCancel, checkBooking, checkFamilyMember, encodePlayerReference, formatCents, openSeasons, orgSlug, parsePlayerReference, refundCents, summarizeSessions, toCents } from "./rules";

const now = new Date("2026-12-10T12:00:00Z");
const session = { status: "scheduled" as const, startsAt: "2026-12-12T01:00:00Z", capacity: 2, bookedCount: 1 };

describe("balanceOf", () => {
  it("sums only this user's cents in this org, ignoring old credit entries", () => {
    const entries = [
      { userId: "u1", orgId: "o1", amountCents: 10000 },
      { userId: "u1", orgId: "o1", amountCents: -1400 },
      { userId: "u1", orgId: "o2", amountCents: 500 },
      { userId: "u2", orgId: "o1", amountCents: 500 },
      { userId: "u1", orgId: "o1", amount: 5 } as unknown as { userId: string; orgId: string; amountCents: number },
    ];
    expect(balanceOf(entries, "u1", "o1")).toBe(8600);
    expect(balanceOf(entries, "u3", "o1")).toBe(0);
  });
});

describe("checkBooking", () => {
  const ok = { session, balanceCents: 1400, priceCents: 1400, alreadyBooked: false, now };
  it("allows a booking when the wallet covers the price and a slot is free", () => {
    expect(checkBooking(ok)).toEqual({ ok: true });
    expect(checkBooking({ ...ok, balanceCents: 0, priceCents: 0 })).toEqual({ ok: true });
  });
  it("rejects when full, short of money, already booked, started or cancelled", () => {
    expect(checkBooking({ ...ok, session: { ...session, bookedCount: 2 } })).toEqual({ ok: false, reason: "full" });
    expect(checkBooking({ ...ok, balanceCents: 1399 })).toEqual({ ok: false, reason: "low_balance" });
    expect(checkBooking({ ...ok, alreadyBooked: true })).toEqual({ ok: false, reason: "already_booked" });
    expect(checkBooking({ ...ok, session: { ...session, startsAt: "2026-12-10T11:00:00Z" } })).toEqual({ ok: false, reason: "session_started" });
    expect(checkBooking({ ...ok, session: { ...session, status: "cancelled" } })).toEqual({ ok: false, reason: "session_not_open" });
  });
});

describe("money", () => {
  it("converts dollars to cents and formats cents", () => {
    expect(toCents(14)).toBe(1400);
    expect(toCents(19.99)).toBe(1999);
    expect(formatCents(7000)).toBe("$70");
    expect(formatCents(1350)).toBe("$13.50");
    expect(formatCents(-1400)).toBe("-$14");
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
  it("round-trips top-up, pack and season references", () => {
    const topup = { userId: "u1", orgId: "o1", kind: "topup" as const, itemId: "7000" };
    expect(parsePlayerReference(encodePlayerReference(topup))).toEqual(topup);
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

describe("refundCents", () => {
  it("returns what the booking paid, nothing for season classes or free adds", () => {
    expect(refundCents({ paidCents: 1400 })).toBe(1400);
    expect(refundCents({})).toBe(0);
    expect(refundCents({ paidCents: 0 })).toBe(0);
    expect(refundCents({ viaSeasonEnrolment: "e1", paidCents: 1400 })).toBe(0);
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
