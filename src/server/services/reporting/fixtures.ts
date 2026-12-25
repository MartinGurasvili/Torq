import type {
  AudienceDays,
  AudienceFixtureScenario,
  AudienceProjection,
  AudienceRow,
} from "@/contracts/audience";
import {
  PLATFORM_DEFINITION,
  PLATFORM_ORDER,
  PLATFORM_ZONE,
  STATUS_LABEL,
} from "./catalog";
import { COMBINED_NOTE, DISPLAY_ZONE, WEBSITE_NOTE, fixturesAllowed } from "./config";
import { completeWindow } from "./windows";

export function buildFixtureProjection(
  days: AudienceDays,
  scenario: AudienceFixtureScenario,
): AudienceProjection {
  if (!fixturesAllowed()) {
    return disconnectedProjection(days);
  }
  const label = `Development fixture · ${scenario} · not live audience data`;
  const base = disconnectedProjection(days);
  if (scenario === "restricted") {
    return {
      ...base,
      fixture: true,
      fixtureLabel: label,
      rows: PLATFORM_ORDER.map((platform) => ({
        ...disconnectedRow(platform, days),
        status: "restricted",
        statusLabel: STATUS_LABEL.restricted,
        source: "Development fixture",
        missing: ["publication grant"],
      })) as AudienceProjection["rows"],
    };
  }

  const rows = PLATFORM_ORDER.map((platform, index) =>
    fixtureRow(platform, days, scenario, index),
  ) as AudienceProjection["rows"];

  const combinedWindow = completeWindow(days, DISPLAY_ZONE);
  const combined =
    scenario === "combined"
      ? {
          views: rows.reduce((sum, row) => sum + (row.views ?? 0), 0),
          period: { start: combinedWindow.startDate, end: combinedWindow.endDate },
          zone: DISPLAY_ZONE,
          note: COMBINED_NOTE,
        }
      : null;

  return {
    ...base,
    rows,
    combined,
    website: {
      views: scenario === "zero" ? 0 : 1280,
      status: scenario === "zero" ? "Reported zero" : "Development fixture",
      period: { start: combinedWindow.startDate, end: combinedWindow.endDate },
      note: WEBSITE_NOTE,
    },
    fixture: true,
    fixtureLabel: label,
  };
}

export function disconnectedProjection(days: AudienceDays): AudienceProjection {
  return {
    days,
    defaultDays: 30,
    supportedDays: [7, 30, 90],
    unsupportedDays: [],
    rows: PLATFORM_ORDER.map((platform) =>
      disconnectedRow(platform, days),
    ) as AudienceProjection["rows"],
    combined: null,
    website: {
      views: null,
      status: STATUS_LABEL.disconnected,
      period: null,
      note: WEBSITE_NOTE,
    },
    fixture: false,
    fixtureLabel: null,
  };
}

function disconnectedRow(
  platform: AudienceRow["platform"],
  days: AudienceDays,
): AudienceRow {
  const window = completeWindow(days, PLATFORM_ZONE[platform]);
  return {
    platform,
    views: null,
    audience: null,
    audienceAsOf: null,
    asOf: null,
    period: { start: window.startDate, end: window.endDate, days },
    zone: window.zone,
    definition: PLATFORM_DEFINITION[platform],
    source: "Not connected",
    lastSuccess: null,
    status: "disconnected",
    statusLabel: STATUS_LABEL.disconnected,
    missing: ["connection"],
  };
}

function fixtureRow(
  platform: AudienceRow["platform"],
  days: AudienceDays,
  scenario: AudienceFixtureScenario,
  index: number,
): AudienceRow {
  const window = completeWindow(days, PLATFORM_ZONE[platform]);
  const viewsByPlatform = [4200, 3100, 1800, 900];
  const period = { start: window.startDate, end: window.endDate, days };
  if (scenario === "partial" && (platform === "youtube" || platform === "threads")) {
    return {
      ...disconnectedRow(platform, days),
      status: "partial",
      statusLabel: STATUS_LABEL.partial,
      source: "Development fixture",
      period,
      missing: platform === "youtube" ? [window.endDate] : ["complete inventory"],
    };
  }
  if (scenario === "stale") {
    return {
      platform,
      views: viewsByPlatform[index] ?? 0,
      audience: 1000 + index * 50,
      audienceAsOf: "2026-12-20T09:00:00.000Z",
      asOf: "2026-12-20T09:00:00.000Z",
      period,
      zone: window.zone,
      definition: PLATFORM_DEFINITION[platform],
      source: "Development fixture",
      lastSuccess: "2026-12-20T09:00:00.000Z",
      status: "stale",
      statusLabel: STATUS_LABEL.stale,
      missing: ["fresh sync"],
    };
  }
  if (scenario === "zero") {
    return {
      platform,
      views: 0,
      audience: 1000 + index * 50,
      audienceAsOf: window.endUtc,
      asOf: window.endUtc,
      period,
      zone: window.zone,
      definition: PLATFORM_DEFINITION[platform],
      source: "Development fixture",
      lastSuccess: window.endUtc,
      status: "zero",
      statusLabel: STATUS_LABEL.zero,
      missing: [],
    };
  }
  if (scenario === "estimate") {
    return {
      platform,
      views: viewsByPlatform[index] ?? 0,
      audience: 1000 + index * 50,
      audienceAsOf: window.endUtc,
      asOf: window.endUtc,
      period,
      zone: window.zone,
      definition: PLATFORM_DEFINITION[platform],
      source: "Development fixture · estimate",
      lastSuccess: window.endUtc,
      status: "estimate",
      statusLabel: STATUS_LABEL.estimate,
      missing: [],
    };
  }
  return {
    platform,
    views: viewsByPlatform[index] ?? 0,
    audience: 1000 + index * 50,
    audienceAsOf: window.endUtc,
    asOf: window.endUtc,
    period,
    zone: window.zone,
    definition: PLATFORM_DEFINITION[platform],
    source: "Development fixture",
    lastSuccess: window.endUtc,
    status: "ok",
    statusLabel: "Development fixture",
    missing: [],
  };
}
