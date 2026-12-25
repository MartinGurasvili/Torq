import type { AudienceDays, AudiencePlatform } from "@/contracts/audience";
import { PLATFORM_ORDER, isAudiencePlatform } from "./catalog";
import { getReportingDb } from "./db";
import type {
  ConnectionRecord,
  MetricWindowRecord,
  SnapshotRecord,
  SourceKind,
  WindowPublication,
  WindowQuality,
} from "./records";

type ConnectionRow = {
  platform: string;
  account: string | null;
  state: ConnectionRecord["state"];
  last_success: string | null;
  last_attempt: string | null;
  missed_runs: number;
  auth_failed: number;
  publish_permitted: number;
  combine_permitted: number;
};

type WindowRow = {
  id: string;
  platform: string;
  account: string;
  metric: "content_views";
  definition: string;
  definition_version: string;
  start_utc: string;
  end_utc: string;
  start_date: string;
  end_date: string;
  zone: string;
  days: number;
  value: number | null;
  quality: WindowQuality;
  coverage_complete: number;
  missing_json: string;
  source: string;
  source_kind: SourceKind;
  revision: number;
  publication: WindowPublication;
  publish_permitted: number;
  combine_permitted: number;
  last_success: string | null;
  as_of: string | null;
  correction_open: number;
  fixture: number;
  checksum: string | null;
};

export function listConnections(): ConnectionRecord[] {
  const rows = getReportingDb()
    .prepare(`SELECT * FROM connections`)
    .all() as ConnectionRow[];
  return PLATFORM_ORDER.map((platform) => {
    const row = rows.find((item) => item.platform === platform);
    return {
      platform,
      account: row?.account ?? null,
      state: row?.state ?? "disconnected",
      lastSuccess: row?.last_success ?? null,
      lastAttempt: row?.last_attempt ?? null,
      missedRuns: row?.missed_runs ?? 0,
      authFailed: Boolean(row?.auth_failed),
      publishPermitted: Boolean(row?.publish_permitted),
      combinePermitted: Boolean(row?.combine_permitted),
    };
  });
}

export function getConnection(platform: AudiencePlatform): ConnectionRecord {
  const found = listConnections().find((item) => item.platform === platform);
  if (!found) {
    return {
      platform,
      account: null,
      state: "disconnected",
      lastSuccess: null,
      lastAttempt: null,
      missedRuns: 0,
      authFailed: false,
      publishPermitted: false,
      combinePermitted: false,
    };
  }
  return found;
}

export function updateConnection(
  platform: AudiencePlatform,
  patch: Partial<{
    account: string | null;
    state: ConnectionRecord["state"];
    lastSuccess: string | null;
    lastAttempt: string | null;
    missedRuns: number;
    authFailed: boolean;
    publishPermitted: boolean;
    combinePermitted: boolean;
  }>,
): void {
  const current = getConnection(platform);
  getReportingDb()
    .prepare(
      `UPDATE connections SET
         account = ?, state = ?, last_success = ?, last_attempt = ?,
         missed_runs = ?, auth_failed = ?, publish_permitted = ?,
         combine_permitted = ?, updated_at = ?
       WHERE platform = ?`,
    )
    .run(
      patch.account === undefined ? current.account : patch.account,
      patch.state ?? current.state,
      patch.lastSuccess === undefined ? current.lastSuccess : patch.lastSuccess,
      patch.lastAttempt === undefined ? current.lastAttempt : patch.lastAttempt,
      patch.missedRuns ?? current.missedRuns,
      (patch.authFailed ?? current.authFailed) ? 1 : 0,
      (patch.publishPermitted ?? current.publishPermitted) ? 1 : 0,
      (patch.combinePermitted ?? current.combinePermitted) ? 1 : 0,
      new Date().toISOString(),
      platform,
    );
}

export function insertWindow(record: MetricWindowRecord): void {
  getReportingDb()
    .prepare(
      `INSERT INTO metric_windows (
         id, platform, account, metric, definition, definition_version,
         start_utc, end_utc, start_date, end_date, zone, days, value, quality,
         coverage_complete, missing_json, source, source_kind, revision, publication,
         publish_permitted, combine_permitted, last_success, as_of, correction_open,
         fixture, checksum, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      record.id,
      record.platform,
      record.account,
      record.metric,
      record.definition,
      record.definitionVersion,
      record.startUtc,
      record.endUtc,
      record.startDate,
      record.endDate,
      record.zone,
      record.days,
      record.value,
      record.quality,
      record.coverageComplete ? 1 : 0,
      JSON.stringify(record.missing),
      record.source,
      record.sourceKind,
      record.revision,
      record.publication,
      record.publishPermitted ? 1 : 0,
      record.combinePermitted ? 1 : 0,
      record.lastSuccess,
      record.asOf,
      record.correctionOpen ? 1 : 0,
      record.fixture ? 1 : 0,
      record.checksum,
      new Date().toISOString(),
      new Date().toISOString(),
    );
}

export function getWindow(id: string): MetricWindowRecord | null {
  const row = getReportingDb()
    .prepare(`SELECT * FROM metric_windows WHERE id = ?`)
    .get(id) as WindowRow | undefined;
  return row ? mapWindow(row) : null;
}

export function listWindows(): MetricWindowRecord[] {
  return (
    getReportingDb()
      .prepare(`SELECT * FROM metric_windows ORDER BY updated_at DESC`)
      .all() as WindowRow[]
  ).map(mapWindow);
}

export function findEffectiveWindow(
  platform: AudiencePlatform,
  days: AudienceDays,
): MetricWindowRecord | null {
  const row = getReportingDb()
    .prepare(
      `SELECT * FROM metric_windows
       WHERE platform = ? AND days = ? AND metric = 'content_views'
         AND publication = 'approved' AND fixture = 0
       ORDER BY revision DESC
       LIMIT 1`,
    )
    .get(platform, days) as WindowRow | undefined;
  return row ? mapWindow(row) : null;
}

export function findOverlappingWindow(input: {
  platform: AudiencePlatform;
  account: string;
  startUtc: string;
  endUtc: string;
  excludeId?: string;
}): MetricWindowRecord | null {
  const rows = (
    getReportingDb()
      .prepare(
        `SELECT * FROM metric_windows
         WHERE platform = ? AND account = ? AND metric = 'content_views'
           AND publication IN ('draft', 'approved', 'hidden')
           AND fixture = 0`,
      )
      .all(input.platform, input.account) as WindowRow[]
  ).map(mapWindow);
  return (
    rows.find((row) => {
      if (input.excludeId && row.id === input.excludeId) {
        return false;
      }
      return row.startUtc < input.endUtc && input.startUtc < row.endUtc;
    }) ?? null
  );
}

export function updateWindow(
  id: string,
  patch: Partial<MetricWindowRecord>,
): MetricWindowRecord | null {
  const current = getWindow(id);
  if (!current) {
    return null;
  }
  const next: MetricWindowRecord = { ...current, ...patch, id: current.id };
  getReportingDb()
    .prepare(
      `UPDATE metric_windows SET
         value = ?, quality = ?, coverage_complete = ?, missing_json = ?,
         revision = ?, publication = ?, publish_permitted = ?, combine_permitted = ?,
         last_success = ?, as_of = ?, correction_open = ?, updated_at = ?
       WHERE id = ?`,
    )
    .run(
      next.value,
      next.quality,
      next.coverageComplete ? 1 : 0,
      JSON.stringify(next.missing),
      next.revision,
      next.publication,
      next.publishPermitted ? 1 : 0,
      next.combinePermitted ? 1 : 0,
      next.lastSuccess,
      next.asOf,
      next.correctionOpen ? 1 : 0,
      new Date().toISOString(),
      id,
    );
  return getWindow(id);
}

export function latestSnapshot(
  platform: AudiencePlatform,
): SnapshotRecord | null {
  const row = getReportingDb()
    .prepare(
      `SELECT platform, value, as_of AS asOf, publication, fixture
       FROM audience_snapshots
       WHERE platform = ? AND fixture = 0 AND publication = 'approved'
       ORDER BY as_of DESC LIMIT 1`,
    )
    .get(platform) as
    | {
        platform: string;
        value: number | null;
        asOf: string;
        publication: WindowPublication;
        fixture: number;
      }
    | undefined;
  if (!row || !isAudiencePlatform(row.platform)) {
    return null;
  }
  return {
    platform: row.platform,
    value: row.value,
    asOf: row.asOf,
    publication: row.publication,
    fixture: Boolean(row.fixture),
  };
}

export function insertSnapshot(record: SnapshotRecord & { id: string; account: string; kind: string }): void {
  getReportingDb()
    .prepare(
      `INSERT INTO audience_snapshots
        (id, platform, account, kind, value, as_of, publication, fixture)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      record.id,
      record.platform,
      record.account,
      record.kind,
      record.value,
      record.asOf,
      record.publication,
      record.fixture ? 1 : 0,
    );
}

function mapWindow(row: WindowRow): MetricWindowRecord {
  return {
    id: row.id,
    platform: row.platform as AudiencePlatform,
    account: row.account,
    metric: "content_views",
    definition: row.definition,
    definitionVersion: row.definition_version,
    startUtc: row.start_utc,
    endUtc: row.end_utc,
    startDate: row.start_date,
    endDate: row.end_date,
    zone: row.zone,
    days: row.days as AudienceDays,
    value: row.value,
    quality: row.quality,
    coverageComplete: Boolean(row.coverage_complete),
    missing: JSON.parse(row.missing_json) as string[],
    source: row.source,
    sourceKind: row.source_kind,
    revision: row.revision,
    publication: row.publication,
    publishPermitted: Boolean(row.publish_permitted),
    combinePermitted: Boolean(row.combine_permitted),
    lastSuccess: row.last_success,
    asOf: row.as_of,
    correctionOpen: Boolean(row.correction_open),
    fixture: Boolean(row.fixture),
    checksum: row.checksum,
  };
}
