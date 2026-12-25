import type {
  AudienceDays,
  AudienceFixtureRequest,
  AudienceFixtureScenario,
  AudienceProjection,
  AudienceRow,
} from "@/contracts/audience";
import { getAudience } from "@/server/services/reporting";
import { fixturesAllowed } from "./config";

const PLATFORMS = ["instagram", "tiktok", "youtube", "threads"] as const;

const DEFINITIONS: Record<(typeof PLATFORMS)[number], string> = {
  instagram:
    "Content views: plays or displays of posts, reels and stories during the stated period.",
  tiktok:
    "Content views during the stated period. Display API counters are not used as dated views.",
  youtube:
    "Channel content views for complete days. Private Analytics is not published from this kit.",
  threads:
    "Content views of posts. Account views measure profile visits and are never used.",
};

export function parseAudienceDays(value: string | undefined): AudienceDays {
  if (value === "7" || value === "90") {
    return Number(value) as AudienceDays;
  }
  return 30;
}

export function parseFixtureScenario(
  value: string | undefined,
): AudienceFixtureRequest | undefined {
  if (!fixturesAllowed() || !value) {
    return undefined;
  }
  const allowed: AudienceFixtureScenario[] = [
    "success",
    "partial",
    "stale",
    "restricted",
    "zero",
    "estimate",
    "combined",
  ];
  if ((allowed as string[]).includes(value)) {
    return { scenario: value as AudienceFixtureScenario };
  }
  return undefined;
}

export async function loadAudienceProjection(
  days: AudienceDays,
  fixture?: AudienceFixtureRequest,
): Promise<AudienceProjection> {
  const fixtureArg = fixturesAllowed() ? fixture : undefined;
  try {
    const projection = await getAudience(days, fixtureArg);
    if (projection.fixture && !fixturesAllowed()) {
      return disconnectedProjection(days);
    }
    return projection;
  } catch {
    // Unavailable audience must not block the enquiry form.
  }
  if (fixtureArg) {
    return labelledDevFixture(days, fixtureArg.scenario);
  }
  return disconnectedProjection(days);
}

export function disconnectedProjection(days: AudienceDays): AudienceProjection {
  return {
    days,
    defaultDays: 30,
    supportedDays: [7, 30, 90],
    unsupportedDays: [],
    rows: PLATFORMS.map((platform) => disconnectedRow(platform)) as AudienceProjection["rows"],
    combined: null,
    website: {
      views: null,
      status: "Unavailable · Not connected",
      period: null,
      note: "Website page views stay separate from platform content views and are not added to them.",
    },
    fixture: false,
    fixtureLabel: null,
  };
}

function disconnectedRow(
  platform: (typeof PLATFORMS)[number],
): AudienceRow {
  return {
    platform,
    views: null,
    audience: null,
    audienceAsOf: null,
    asOf: null,
    period: null,
    zone: null,
    definition: DEFINITIONS[platform],
    source: "Not connected",
    lastSuccess: null,
    status: "disconnected",
    statusLabel: "Unavailable · Not connected",
    missing: ["connection"],
  };
}

function labelledDevFixture(
  days: AudienceDays,
  scenario: AudienceFixtureScenario,
): AudienceProjection {
  const period = fixturePeriod(days);
  const base = disconnectedProjection(days);
  const label = `Development fixture · ${scenario} · not live audience data`;

  if (scenario === "restricted") {
    return {
      ...base,
      fixture: true,
      fixtureLabel: label,
      rows: PLATFORMS.map((platform) => ({
        ...disconnectedRow(platform),
        status: "restricted" as const,
        statusLabel: "Unavailable · Not cleared for publication",
        source: "Development fixture",
        missing: ["publication grant"],
      })) as AudienceProjection["rows"],
    };
  }

  const rows = PLATFORMS.map((platform, index) =>
    fixtureRow(platform, days, period, scenario, index),
  ) as AudienceProjection["rows"];

  const combined =
    scenario === "combined"
      ? {
          views: rows.reduce((sum, row) => sum + (row.views ?? 0), 0),
          period: { start: period.start, end: period.end },
          zone: "Europe/London",
          note: "Repeat views and the same viewer across platforms may count more than once. This is not unique reach.",
        }
      : null;

  return {
    ...base,
    rows,
    combined,
    website: {
      views: scenario === "zero" ? 0 : 1280,
      status: scenario === "zero" ? "Reported zero" : "Development fixture",
      period: { start: period.start, end: period.end },
      note: "Website page views stay separate from platform content views and are not added to them.",
    },
    fixture: true,
    fixtureLabel: label,
  };
}

function fixtureRow(
  platform: (typeof PLATFORMS)[number],
  days: AudienceDays,
  period: { start: string; end: string },
  scenario: AudienceFixtureScenario,
  index: number,
): AudienceRow {
  const viewsByPlatform = [4200, 3100, 1800, 900];
  if (scenario === "partial" && (platform === "youtube" || platform === "threads")) {
    return {
      ...disconnectedRow(platform),
      status: "partial",
      statusLabel: "Partial · Missing dates",
      source: "Development fixture",
      period: { ...period, days },
      zone: "Europe/London",
      missing: platform === "youtube" ? ["2026-12-20"] : ["complete inventory"],
    };
  }
  if (scenario === "stale") {
    return {
      platform,
      views: viewsByPlatform[index] ?? 0,
      audience: 1000 + index * 50,
      audienceAsOf: "2026-12-20T09:00:00.000Z",
      asOf: "2026-12-20T09:00:00.000Z",
      period: { ...period, days },
      zone: platform === "youtube" ? "America/Los_Angeles" : "Europe/London",
      definition: DEFINITIONS[platform],
      source: "Development fixture",
      lastSuccess: "2026-12-20T09:00:00.000Z",
      status: "stale",
      statusLabel: "Stale · Last successful update shown",
      missing: ["fresh sync"],
    };
  }
  if (scenario === "zero") {
    return {
      platform,
      views: 0,
      audience: 1000 + index * 50,
      audienceAsOf: "2026-12-23T09:00:00.000Z",
      asOf: "2026-12-23T09:00:00.000Z",
      period: { ...period, days },
      zone: platform === "youtube" ? "America/Los_Angeles" : "Europe/London",
      definition: DEFINITIONS[platform],
      source: "Development fixture",
      lastSuccess: "2026-12-23T09:00:00.000Z",
      status: "zero",
      statusLabel: "Reported zero",
      missing: [],
    };
  }
  if (scenario === "estimate") {
    return {
      platform,
      views: viewsByPlatform[index] ?? 0,
      audience: 1000 + index * 50,
      audienceAsOf: "2026-12-23T09:00:00.000Z",
      asOf: "2026-12-23T09:00:00.000Z",
      period: { ...period, days },
      zone: "Europe/London",
      definition: DEFINITIONS[platform],
      source: "Development fixture · estimate",
      lastSuccess: "2026-12-23T09:00:00.000Z",
      status: "estimate",
      statusLabel: "Estimate · Not an exact period total",
      missing: [],
    };
  }
  return {
    platform,
    views: viewsByPlatform[index] ?? 0,
    audience: 1000 + index * 50,
    audienceAsOf: "2026-12-23T09:00:00.000Z",
    asOf: "2026-12-23T09:00:00.000Z",
    period: { ...period, days },
    zone: platform === "youtube" ? "America/Los_Angeles" : "Europe/London",
    definition: DEFINITIONS[platform],
    source: "Development fixture",
    lastSuccess: "2026-12-23T09:00:00.000Z",
    status: "ok",
    statusLabel: "Development fixture",
    missing: [],
  };
}

function fixturePeriod(days: AudienceDays): { start: string; end: string } {
  const end = new Date("2026-12-23T00:00:00.000Z");
  const start = new Date(end);
  start.setUTCDate(end.getUTCDate() - (days - 1));
  return {
    start: start.toISOString().slice(0, 10),
    end: end.toISOString().slice(0, 10),
  };
}
