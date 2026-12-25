import { afterEach, describe, expect, it, vi } from "vitest";
import {
  disconnectedProjection,
  loadAudienceProjection,
  parseFixtureScenario,
} from "@/server/services/enquiries/audience";
import { fixturesAllowed } from "@/server/services/enquiries/config";
import { resetReportingDbForTests } from "@/server/services/reporting";
import { setupEnquiryTestEnv } from "./helpers";

describe("audience projection defaults", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("keeps four disconnected rows and omits a combined total", () => {
    const projection = disconnectedProjection(30);
    expect(projection.rows).toHaveLength(4);
    expect(projection.rows.map((row) => row.platform)).toEqual([
      "instagram",
      "tiktok",
      "youtube",
      "threads",
    ]);
    for (const row of projection.rows) {
      expect(row.views).toBeNull();
      expect(row.statusLabel).toBe("Unavailable · Not connected");
    }
    expect(projection.combined).toBeNull();
    expect(projection.fixture).toBe(false);
    expect(projection.website.views).toBeNull();
  });

  it("ignores fixture scenarios in production", () => {
    vi.stubEnv("APP_MODE", "production");
    expect(parseFixtureScenario("success")).toBeUndefined();
  });
});

describe("advertise audience loading", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("loads the labelled success fixture from getAudience in development", async () => {
    setupEnquiryTestEnv();
    vi.stubEnv("APP_MODE", "test");
    resetReportingDbForTests();
    const projection = await loadAudienceProjection(30, { scenario: "success" });
    expect(projection.fixture).toBe(true);
    expect(projection.fixtureLabel).toMatch(/Development fixture · success/);
    expect(projection.fixtureLabel).toMatch(/not live audience data/);
    expect(projection.rows[0]?.views).toBe(4200);
    expect(projection.rows.every((row) => row.source.includes("Development fixture"))).toBe(
      true,
    );
    expect(projection.combined).toBeNull();
  });

  it("returns no fixture and no fabricated views in production", async () => {
    setupEnquiryTestEnv();
    vi.stubEnv("APP_MODE", "production");
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("TORQ_REPORTING_SQLITE_PATH", ":memory:");
    resetReportingDbForTests();
    expect(fixturesAllowed()).toBe(false);
    expect(parseFixtureScenario("success")).toBeUndefined();

    const requested = await loadAudienceProjection(30, { scenario: "success" });
    expect(requested.fixture).toBe(false);
    expect(requested.fixtureLabel).toBeNull();
    expect(requested.combined).toBeNull();
    for (const row of requested.rows) {
      expect(row.views).toBeNull();
      expect(row.statusLabel).toBe("Unavailable · Not connected");
      expect(row.source).not.toMatch(/fixture/i);
    }
    expect(requested.website.views).toBeNull();

    const fallback = disconnectedProjection(30);
    expect(fallback.rows.every((row) => row.views === null)).toBe(true);
  });
});
