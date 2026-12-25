import { describe, expect, it } from "vitest";
import {
  completeWindow,
  windowsShareInstants,
  zonedMidnightUtc,
} from "@/server/services/reporting/windows";

describe("complete windows and DST", () => {
  it("excludes today and uses complete days", () => {
    const now = new Date("2026-12-24T15:00:00.000Z");
    const window = completeWindow(7, "UTC", now);
    expect(window.endDate).toBe("2026-12-23");
    expect(window.startDate).toBe("2026-12-17");
  });

  it("does not treat equal date strings in different zones as the same window", () => {
    const now = new Date("2026-03-09T12:00:00.000Z");
    const utc = completeWindow(7, "UTC", now);
    const pacific = completeWindow(7, "America/Los_Angeles", now);
    expect(utc.startDate).toBe(pacific.startDate);
    expect(windowsShareInstants(utc, pacific)).toBe(false);
  });

  it("uses a 23-hour Pacific spring-forward day boundary", () => {
    const start = zonedMidnightUtc("2026-03-08", "America/Los_Angeles");
    const end = zonedMidnightUtc("2026-03-09", "America/Los_Angeles");
    expect(end.getTime() - start.getTime()).toBe(23 * 60 * 60 * 1000);
  });
});
