import { describe, expect, it } from "vitest";
import { occurrences, sessionId, zonedToUtc } from "../src/domain/schedule";

// Tests use fixed reference zones so they don't depend on Alberta's
// daylight-saving rules: America/Denver switches between UTC-7 and UTC-6,
// America/Regina stays at UTC-6. Production uses America/Edmonton via the
// runtime's time zone database.
describe("zonedToUtc", () => {
  it("handles standard time", () => {
    expect(zonedToUtc("2026-12-10", "18:00", "America/Denver").toISOString()).toBe("2026-12-11T01:00:00.000Z");
  });
  it("handles daylight time", () => {
    expect(zonedToUtc("2027-07-10", "18:00", "America/Denver").toISOString()).toBe("2027-07-11T00:00:00.000Z");
  });
  it("handles a zone without daylight saving", () => {
    expect(zonedToUtc("2026-12-10", "18:00", "America/Regina").toISOString()).toBe("2026-12-11T00:00:00.000Z");
  });
});

describe("occurrences", () => {
  const dropin = { weekdays: [2, 4], startTime: "19:00", startsOn: "2026-12-01" }; // Tue, Thu
  it("lists matching weekdays in the window", () => {
    expect(occurrences(dropin, "2026-12-07", 7, "America/Denver")).toEqual([
      "2026-12-09T02:00:00.000Z", // Tue Dec 8, 7 pm
      "2026-12-11T02:00:00.000Z", // Thu Dec 10, 7 pm
    ]);
  });
  it("stops at the end of a training season", () => {
    const season = { weekdays: [6], startTime: "10:00", startsOn: "2027-01-09", endsOn: "2027-01-16" };
    expect(occurrences(season, "2027-01-01", 30)).toHaveLength(2);
  });
});

describe("sessionId", () => {
  it("is stable for the same series and time", () => {
    expect(sessionId("s1", "2026-12-09T02:00:00.000Z")).toBe("s1_202612090200");
  });
});
