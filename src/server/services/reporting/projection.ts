import type {
  AudienceDays,
  AudienceFixtureRequest,
  AudiencePlatform,
  AudienceProjection,
  AudienceRow,
  AudienceRowStatus,
} from "@/contracts/audience";
import {
  PLATFORM_DEFINITION,
  PLATFORM_ORDER,
  PLATFORM_ZONE,
  STATUS_LABEL,
} from "./catalog";
import {
  COMBINED_NOTE,
  STALE_AFTER_MS,
  WEBSITE_NOTE,
  fixturesAllowed,
  liveCredentialNamesPresent,
  reportingNow,
} from "./config";
import { enqueueAnalystAlert } from "./alerts";
import { getReportingDb } from "./db";
import { ReportingError } from "./errors";
import { buildFixtureProjection, disconnectedProjection } from "./fixtures";
import {
  findEffectiveWindow,
  getConnection,
  latestSnapshot,
  listConnections,
} from "./store";
import { completeWindow, isAudienceDays, windowsShareInstants } from "./windows";
import type { ConnectionRecord, MetricWindowRecord } from "./records";

export async function getAudience(
  days: AudienceDays,
  fixture?: AudienceFixtureRequest,
): Promise<AudienceProjection> {
  if (!isAudienceDays(days)) {
    throw new ReportingError("INVALID_DAYS", "days must be 7, 30 or 90.", {
      days: "Use 7, 30 or 90 complete days.",
    });
  }
  evaluateOperationalAlerts();
  if (fixture && fixturesAllowed()) {
    return buildFixtureProjection(days, fixture.scenario);
  }
  return projectStoredAudience(days);
}

export function projectStoredAudience(days: AudienceDays): AudienceProjection {
  const rows = PLATFORM_ORDER.map((platform) =>
    projectRow(platform, days),
  ) as AudienceProjection["rows"];
  return {
    days,
    defaultDays: 30,
    supportedDays: [7, 30, 90],
    unsupportedDays: [],
    rows,
    combined: maybeCombined(rows, days),
    website: projectWebsite(days),
    fixture: false,
    fixtureLabel: null,
  };
}

function projectRow(platform: AudiencePlatform, days: AudienceDays): AudienceRow {
  const connection = getConnection(platform);
  if (connection.state === "disconnected" || connection.state === "revoked") {
    return {
      ...disconnectedBase(platform, days),
      missing: connection.state === "revoked" ? ["consent revoked"] : ["connection"],
    };
  }

  const stored = findEffectiveWindow(platform, days);
  const snapshot = latestSnapshot(platform);
  if (!stored) {
    if (platform === "youtube") {
      return restrictedRow(platform, days, connection, snapshot);
    }
    return {
      ...disconnectedBase(platform, days),
      source: connection.account ? "Connected · no approved window" : "Not connected",
      lastSuccess: connection.lastSuccess,
      status: "partial",
      statusLabel: STATUS_LABEL.partial,
      missing: ["approved period window"],
      audience: snapshot?.value ?? null,
      audienceAsOf: snapshot?.asOf ?? null,
    };
  }

  if (
    platform === "youtube" &&
    stored.sourceKind !== "licensed_manual"
  ) {
    return restrictedRow(platform, days, connection, snapshot, stored);
  }
  if (!stored.publishPermitted || stored.publication !== "approved") {
    return restrictedRow(platform, days, connection, snapshot, stored);
  }

  const stale = isStale(connection, stored);
  let status: AudienceRowStatus = "ok";
  if (stale) {
    status = "stale";
  } else if (stored.correctionOpen || !stored.coverageComplete || stored.missing.length > 0) {
    status = "partial";
  } else if (stored.quality === "estimate") {
    status = "estimate";
  } else if (stored.value === 0) {
    status = "zero";
  } else if (stored.value === null) {
    status = "partial";
  }

  const views =
    status === "partial" && stored.value === null ? null : stored.value;

  return {
    platform,
    views: status === "partial" && !stored.coverageComplete ? stored.value : views,
    audience: snapshot?.value ?? null,
    audienceAsOf: snapshot?.asOf ?? null,
    asOf: stored.asOf,
    period: {
      start: stored.startDate,
      end: stored.endDate,
      days,
    },
    zone: stored.zone,
    definition: stored.definition || PLATFORM_DEFINITION[platform],
    source: stored.source,
    lastSuccess: stored.lastSuccess ?? connection.lastSuccess,
    status,
    statusLabel: STATUS_LABEL[status],
    missing: stale
      ? [...stored.missing, "fresh sync"]
      : stored.missing,
  };
}

function disconnectedBase(
  platform: AudiencePlatform,
  days: AudienceDays,
): AudienceRow {
  return disconnectedProjection(days).rows.find((row) => row.platform === platform)!;
}

function restrictedRow(
  platform: AudiencePlatform,
  days: AudienceDays,
  connection: ConnectionRecord,
  snapshot: ReturnType<typeof latestSnapshot>,
  stored?: MetricWindowRecord,
): AudienceRow {
  const window = completeWindow(days, PLATFORM_ZONE[platform]);
  return {
    platform,
    views: null,
    audience: snapshot?.value ?? null,
    audienceAsOf: snapshot?.asOf ?? null,
    asOf: stored?.asOf ?? null,
    period: stored
      ? { start: stored.startDate, end: stored.endDate, days }
      : { start: window.startDate, end: window.endDate, days },
    zone: stored?.zone ?? window.zone,
    definition: stored?.definition ?? PLATFORM_DEFINITION[platform],
    source: stored?.source ?? "Not cleared for publication",
    lastSuccess: stored?.lastSuccess ?? connection.lastSuccess,
    status: "restricted",
    statusLabel: STATUS_LABEL.restricted,
    missing: ["publication grant"],
  };
}

function isStale(
  connection: ConnectionRecord,
  stored: MetricWindowRecord,
): boolean {
  const stamp = stored.lastSuccess ?? connection.lastSuccess;
  if (!stamp) {
    return true;
  }
  return reportingNow().getTime() - Date.parse(stamp) > STALE_AFTER_MS;
}

function maybeCombined(
  rows: AudienceProjection["rows"],
  days: AudienceDays,
): AudienceProjection["combined"] {
  const connections = listConnections();
  if (connections.some((item) => !item.combinePermitted || !item.publishPermitted)) {
    return null;
  }
  if (
    rows.some(
      (row) =>
        (row.status !== "ok" && row.status !== "zero") ||
        row.views === null ||
        row.missing.length > 0,
    )
  ) {
    return null;
  }
  const windows = PLATFORM_ORDER.map((platform) =>
    findEffectiveWindow(platform, days),
  );
  if (windows.some((window) => !window || window.quality !== "exact" || window.correctionOpen || !window.coverageComplete || !window.combinePermitted)) {
    return null;
  }
  const first = windows[0];
  if (!first) {
    return null;
  }
  if (
    windows.some(
      (window) =>
        !window ||
        !windowsShareInstants(
          { startUtc: first.startUtc, endUtc: first.endUtc },
          { startUtc: window.startUtc, endUtc: window.endUtc },
        ),
    )
  ) {
    return null;
  }
  if (windows.some((window) => window?.platform === "youtube" && window.sourceKind !== "licensed_manual")) {
    return null;
  }
  return {
    views: rows.reduce((sum, row) => sum + (row.views ?? 0), 0),
    period: { start: first.startDate, end: first.endDate },
    zone: first.zone,
    note: COMBINED_NOTE,
  };
}

function projectWebsite(days: AudienceDays): AudienceProjection["website"] {
  const row = getReportingDb()
    .prepare(
      `SELECT value, status, start_date AS startDate, end_date AS endDate
       FROM website_windows
       WHERE days = ? AND fixture = 0
       ORDER BY end_date DESC LIMIT 1`,
    )
    .get(days) as
    | {
        value: number | null;
        status: string;
        startDate: string;
        endDate: string;
      }
    | undefined;
  if (!row) {
    return {
      views: null,
      status: STATUS_LABEL.disconnected,
      period: null,
      note: WEBSITE_NOTE,
    };
  }
  return {
    views: row.value,
    status: row.status,
    period: { start: row.startDate, end: row.endDate },
    note: WEBSITE_NOTE,
  };
}

export function evaluateOperationalAlerts(): void {
  if (liveCredentialNamesPresent().length > 0) {
    enqueueAnalystAlert({
      idempotencyKey: "reporting.alert:live-credentials",
      adminPath: "/admin/reports",
      summary: "Live reporting credentials were refused.",
      platform: null,
    });
  }
  const now = reportingNow().getTime();
  for (const connection of listConnections()) {
    if (connection.authFailed) {
      enqueueAnalystAlert({
        idempotencyKey: `reporting.alert:${connection.platform}:auth`,
        adminPath: "/admin/reports",
        summary: "A reporting connection needs analyst review.",
        platform: connection.platform,
      });
    }
    if (connection.missedRuns >= 2) {
      enqueueAnalystAlert({
        idempotencyKey: `reporting.alert:${connection.platform}:missed`,
        adminPath: "/admin/reports",
        summary: "A reporting feed missed two expected runs.",
        platform: connection.platform,
      });
    }
    if (
      connection.lastSuccess &&
      now - Date.parse(connection.lastSuccess) > STALE_AFTER_MS
    ) {
      enqueueAnalystAlert({
        idempotencyKey: `reporting.alert:${connection.platform}:stale`,
        adminPath: "/admin/reports",
        summary: "A reporting feed is stale and needs analyst review.",
        platform: connection.platform,
      });
    }
  }
}
