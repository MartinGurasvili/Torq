import { beforeEach, describe, expect, it } from "vitest";
import { GET as getAudienceRoute } from "@/app/api/v1/audience/route";
import {
  fetchInstagramInsights,
  validateInstagramInsights,
} from "@/server/connectors/instagram";
import { validateThreadsInsights } from "@/server/connectors/threads";
import { validateTikTokPayload } from "@/server/connectors/tiktok";
import { validateYouTubePayload } from "@/server/connectors/youtube";
import { parseNativeImport } from "@/server/connectors/imports";
import {
  applyReportAction,
  disconnectPlatform,
  getAudience,
  ingestCounterEstimate,
  ingestLocalPayload,
  previewImport,
  recordCounterSample,
  recordPost,
  refreshConnection,
  resetReportingDbForTests,
} from "@/server/services/reporting";
import { insertWindow, updateConnection } from "@/server/services/reporting/store";
import { completeWindow } from "@/server/services/reporting/windows";
import { isolateReportingEnv } from "./helpers";
import type { MetricWindowRecord } from "@/server/services/reporting/records";

function approvedWindow(
  partial: Partial<MetricWindowRecord> &
    Pick<MetricWindowRecord, "id" | "platform" | "zone">,
): MetricWindowRecord {
  const window = completeWindow(30, partial.zone);
  return {
    account: "local",
    metric: "content_views",
    definition: "Content views",
    definitionVersion: "1",
    startUtc: window.startUtc,
    endUtc: window.endUtc,
    startDate: window.startDate,
    endDate: window.endDate,
    days: 30,
    value: 10,
    quality: "exact",
    coverageComplete: true,
    missing: [],
    source: "Local validated payload",
    sourceKind: "api",
    revision: 1,
    publication: "approved",
    publishPermitted: true,
    combinePermitted: true,
    lastSuccess: "2026-12-24T12:00:00.000Z",
    asOf: "2026-12-24T12:00:00.000Z",
    correctionOpen: false,
    fixture: false,
    checksum: null,
    ...partial,
  };
}

describe("audience projection", () => {
  beforeEach(() => {
    isolateReportingEnv();
    resetReportingDbForTests();
  });

  it("returns four disconnected rows and no combined total", async () => {
    const projection = await getAudience(30);
    expect(projection.rows.map((row) => row.platform)).toEqual([
      "instagram",
      "tiktok",
      "youtube",
      "threads",
    ]);
    expect(projection.rows.every((row) => row.status === "disconnected")).toBe(
      true,
    );
    expect(projection.rows.every((row) => row.views === null)).toBe(true);
    expect(projection.combined).toBeNull();
    expect(projection.fixture).toBe(false);
    expect(projection.website.views).toBeNull();
  });

  it("serves labelled fixtures only when requested", async () => {
    const live = await getAudience(30);
    const fixture = await getAudience(30, { scenario: "success" });
    expect(live.fixture).toBe(false);
    expect(fixture.fixture).toBe(true);
    expect(fixture.fixtureLabel).toMatch(/Development fixture/);
    const combined = await getAudience(30, { scenario: "combined" });
    expect(combined.combined?.note).toMatch(/not unique reach/i);
  });

  it("hides fixtures in production", async () => {
    process.env.APP_MODE = "production";
    const projection = await getAudience(30, { scenario: "success" });
    expect(projection.fixture).toBe(false);
    expect(projection.rows[0]?.status).toBe("disconnected");
  });

  it("rejects invalid days on the public route", async () => {
    const response = await getAudienceRoute(
      new Request("http://localhost/api/v1/audience?days=14"),
    );
    expect(response.status).toBe(400);
  });
});

describe("provider validation", () => {
  beforeEach(() => {
    isolateReportingEnv();
  });

  it("rejects Instagram profile views and accepts a reported zero", () => {
    expect(() =>
      validateInstagramInsights({ metric: "profile_views", value: 9 }),
    ).toThrow(/views metric/);
    expect(validateInstagramInsights({ metric: "views", total_value: 0 })).toEqual(
      { metric: "views", value: 0, unavailable: false },
    );
    expect(
      validateInstagramInsights({ metric: "views", empty: true }).unavailable,
    ).toBe(true);
  });

  it("never uses Threads account views", () => {
    expect(() =>
      validateThreadsInsights({ scope: "user", metric: "views", value: 50 }),
    ).toThrow(/profile visits/);
  });

  it("treats TikTok display counters as estimates, not period views", () => {
    expect(
      validateTikTokPayload({ source: "display_counter", view_count: 12 }),
    ).toMatchObject({ estimate: true, definition: "counter" });
    expect(() =>
      validateTikTokPayload({
        source: "display_counter",
        view_count: 12,
        period_views: 12,
      }),
    ).toThrow(/counters/);
  });

  it("keeps YouTube Analytics private and rejects lifetime totals", () => {
    expect(
      validateYouTubePayload({
        source: "analytics_api",
        metric: "views",
        views: 4,
        zone: "America/Los_Angeles",
      }).publicPublishable,
    ).toBe(false);
    expect(() =>
      validateYouTubePayload({
        source: "data_api_lifetime",
        metric: "views",
        views: 99,
      }),
    ).toThrow(/lifetime/);
  });

  it("refuses live credentials", () => {
    process.env.THREADS_ACCESS_TOKEN = "reporting-token";
    expect(() =>
      validateInstagramInsights({ metric: "views", total_value: 1 }),
    ).toThrow(/Live reporting credentials/);
    delete process.env.THREADS_ACCESS_TOKEN;
  });

  it("does not treat a Meta app secret as a live reporting credential", () => {
    process.env.INSTAGRAM_APP_SECRET = "app-secret-only";
    expect(() =>
      validateInstagramInsights({ metric: "views", total_value: 1 }),
    ).not.toThrow();
    delete process.env.INSTAGRAM_APP_SECRET;
  });

  it("keeps local reporting usable when the Journal Instagram token is set", async () => {
    process.env.INSTAGRAM_ACCESS_TOKEN = "journal-media-token";
    process.env.INSTAGRAM_USER_ID = "17841400000000000";
    expect(validateInstagramInsights({ metric: "views", total_value: 1 })).toEqual({
      metric: "views",
      value: 1,
      unavailable: false,
    });
    expect(() =>
      previewImport(
        JSON.stringify({
          rows: [
            {
              platform: "instagram",
              account: "local",
              metric: "content_views",
              start: "2026-11-25",
              end: "2026-12-24",
              zone: "Europe/London",
              value: 4,
              unit: "count",
              definition: "Instagram content views",
            },
          ],
        }),
      ),
    ).not.toThrow();
    expect(refreshConnection("instagram").platform).toBe("instagram");
    await expect(fetchInstagramInsights()).rejects.toThrow(
      /Live Instagram reads are closed/,
    );
    delete process.env.INSTAGRAM_ACCESS_TOKEN;
    delete process.env.INSTAGRAM_USER_ID;
  });
});

describe("counting, overlap, corrections and publication", () => {
  beforeEach(() => {
    isolateReportingEnv();
    resetReportingDbForTests();
  });

  it("marks missing baselines and negative corrections as gaps", () => {
    recordPost({
      platform: "tiktok",
      postId: "old",
      createdOn: "2026-01-01",
      state: "public",
    });
    recordCounterSample({
      platform: "tiktok",
      postId: "old",
      observedAt: "2026-12-23T00:00:00.000Z",
      value: 20,
    });
    const missing = ingestCounterEstimate({
      platform: "tiktok",
      account: "local",
      days: 30,
    });
    expect(missing.value).toBeNull();
    expect(missing.missing.join(" ")).toMatch(/baseline/);

    recordCounterSample({
      platform: "tiktok",
      postId: "old",
      observedAt: "2026-11-23T00:00:00.000Z",
      value: 40,
    });
    const negative = ingestCounterEstimate({
      platform: "tiktok",
      account: "local",
      days: 30,
    });
    expect(negative.correctionOpen).toBe(true);
    expect(negative.value).toBeNull();
  });

  it("rejects overlapping imports", () => {
    ingestLocalPayload({
      platform: "instagram",
      account: "local",
      days: 30,
      payload: { metric: "views", total_value: 5 },
    });
    expect(() =>
      ingestLocalPayload({
        platform: "instagram",
        account: "local",
        days: 30,
        payload: { metric: "views", total_value: 6 },
      }),
    ).toThrow(/overlapping/);
  });

  it("does not publish YouTube Analytics and omits stale totals from combination", async () => {
    const youtube = ingestLocalPayload({
      platform: "youtube",
      account: "local",
      days: 30,
      payload: {
        source: "analytics_api",
        metric: "views",
        views: 11,
        zone: "America/Los_Angeles",
      },
    });
    expect(() =>
      applyReportAction({
        id: youtube.id,
        action: "approve",
        revision: 1,
        actorId: "analyst",
        publishPermitted: true,
      }),
    ).toThrow(/cannot be approved/);

    updateConnection("instagram", {
      state: "local",
      lastSuccess: "2026-12-20T00:00:00.000Z",
      publishPermitted: true,
      combinePermitted: true,
    });
    insertWindow(
      approvedWindow({
        id: "win_ig",
        platform: "instagram",
        zone: "UTC",
        lastSuccess: "2026-12-20T00:00:00.000Z",
      }),
    );
    const projection = await getAudience(30);
    expect(projection.rows[0]?.status).toBe("stale");
    expect(projection.combined).toBeNull();
  });

  it("publishes a true zero and a cleared combined fixture-quality total only when gates pass", async () => {
    const zones = {
      instagram: "UTC",
      tiktok: "UTC",
      youtube: "UTC",
      threads: "UTC",
    } as const;
    for (const platform of ["instagram", "tiktok", "youtube", "threads"] as const) {
      updateConnection(platform, {
        state: "local",
        lastSuccess: "2026-12-24T12:00:00.000Z",
        publishPermitted: true,
        combinePermitted: true,
      });
      insertWindow(
        approvedWindow({
          id: `win_${platform}`,
          platform,
          zone: zones[platform],
          value: platform === "threads" ? 0 : 10,
          sourceKind: platform === "youtube" ? "licensed_manual" : "import",
        }),
      );
    }
    const projection = await getAudience(30);
    expect(projection.rows[3]?.status).toBe("zero");
    expect(projection.rows[3]?.views).toBe(0);
    expect(projection.combined?.views).toBe(30);
  });

  it("does not combine windows whose actual instants differ across zones", async () => {
    for (const platform of ["instagram", "tiktok", "youtube", "threads"] as const) {
      updateConnection(platform, {
        state: "local",
        lastSuccess: "2026-12-24T12:00:00.000Z",
        publishPermitted: true,
        combinePermitted: true,
      });
      insertWindow(
        approvedWindow({
          id: `win_${platform}`,
          platform,
          zone: platform === "youtube" ? "America/Los_Angeles" : "UTC",
          sourceKind: platform === "youtube" ? "licensed_manual" : "import",
        }),
      );
    }
    const projection = await getAudience(30);
    expect(projection.combined).toBeNull();
  });

  it("unpublishes rows after consent is revoked", async () => {
    updateConnection("instagram", {
      state: "local",
      lastSuccess: "2026-12-24T12:00:00.000Z",
      publishPermitted: true,
    });
    insertWindow(
      approvedWindow({
        id: "win_ig_revoke",
        platform: "instagram",
        zone: "UTC",
      }),
    );
    const before = await getAudience(30);
    expect(before.rows[0]?.views).toBe(10);
    disconnectPlatform("instagram", "analyst");
    const after = await getAudience(30);
    expect(after.rows[0]?.status).toBe("disconnected");
    expect(after.rows[0]?.views).toBeNull();
    expect(after.rows[0]?.missing).toContain("consent revoked");
  });

  it("rejects Threads account-view imports", () => {
    expect(() =>
      parseNativeImport(
        JSON.stringify([
          {
            platform: "threads",
            account: "local",
            metric: "content_views",
            start: "2026-11-24",
            end: "2026-12-23",
            zone: "UTC",
            value: 3,
            unit: "count",
            definition: "Account views of the profile",
          },
        ]),
      ),
    ).toThrow(/account views/);
  });
});
