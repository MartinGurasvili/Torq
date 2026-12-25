import { beforeEach, describe, expect, it } from "vitest";
import { GET as getAudienceRoute } from "@/app/api/v1/audience/route";
import { getAudience } from "@/server/services/reporting";
import { isolateReportingEnv } from "../reporting/helpers";

describe("release reporting honesty", () => {
  beforeEach(() => {
    isolateReportingEnv();
  });

  it("publishes four disconnected rows and no combined total by default", async () => {
    const projection = await getAudience(30);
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
    expect(projection.website.views).toBeNull();
    expect(projection.fixture).toBe(false);
  });

  it("labels development fixtures and still omits a live combined claim on the default kit", async () => {
    const fixture = await getAudience(30, { scenario: "success" });
    expect(fixture.fixture).toBe(true);
    expect(fixture.fixtureLabel).toMatch(/development/i);

    const response = await getAudienceRoute(
      new Request("http://localhost/api/v1/audience?days=30"),
    );
    const json = (await response.json()) as {
      data: { combined: unknown; fixture: boolean; rows: Array<{ statusLabel: string }> };
    };
    expect(response.status).toBe(200);
    expect(json.data.fixture).toBe(false);
    expect(json.data.combined).toBeNull();
    expect(json.data.rows.every((row) => row.statusLabel.includes("Not connected"))).toBe(
      true,
    );
  });

  it("hides fixtures when APP_MODE is production", async () => {
    const previous = process.env.APP_MODE;
    process.env.APP_MODE = "production";
    try {
      const response = await getAudienceRoute(
        new Request("http://localhost/api/v1/audience?days=30&fixture=success"),
      );
      const json = (await response.json()) as {
        data: { fixture: boolean; combined: unknown };
      };
      expect(json.data.fixture).toBe(false);
      expect(json.data.combined).toBeNull();
    } finally {
      process.env.APP_MODE = previous;
    }
  });
});
