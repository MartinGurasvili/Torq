import type { AudienceDays, AudiencePlatform } from "@/contracts/audience";
import { parseNativeImport } from "@/server/connectors/imports";
import { refuseLiveConnectors } from "@/server/connectors/guard";
import { validateInstagramInsights } from "@/server/connectors/instagram";
import { validateThreadsInsights } from "@/server/connectors/threads";
import { validateTikTokPayload } from "@/server/connectors/tiktok";
import { validateYouTubePayload } from "@/server/connectors/youtube";
import { acknowledgeAlert, listAnalystAlerts } from "./alerts";
import {
  PLATFORM_AUDIENCE_KIND,
  PLATFORM_DEFINITION,
  PLATFORM_ZONE,
  isAudiencePlatform,
} from "./catalog";
import { reportingNow } from "./config";
import { estimatePeriodFromCounters } from "./counters";
import { getReportingDb, writeReportingAudit } from "./db";
import { ReportingError } from "./errors";
import { listEvidenceForWindow, storePrivateEvidence } from "./evidence";
import { randomId } from "./ids";
import type { MetricWindowRecord } from "./records";
import {
  findOverlappingWindow,
  getConnection,
  getWindow,
  insertSnapshot,
  insertWindow,
  listConnections,
  listWindows,
  updateConnection,
  updateWindow,
} from "./store";
import { completeWindow, isAudienceDays } from "./windows";

export function getReportsDashboard() {
  return {
    connections: listConnections(),
    windows: listWindows().filter((window) => !window.fixture),
    alerts: listAnalystAlerts(),
    imports: listImports(),
  };
}

export function getReportDetail(id: string) {
  const window = getWindow(id);
  if (!window || window.fixture) {
    throw new ReportingError("NOT_FOUND", "Report not found.");
  }
  return {
    window,
    evidence: listEvidenceForWindow(id),
    corrections: listCorrections(id),
  };
}

export function previewImport(raw: string) {
  refuseLiveConnectors();
  const preview = parseNativeImport(raw);
  const overlaps = preview.rows.map((row) => {
    const days = daysBetween(row.start, row.end);
    const zone = row.zone;
    const startUtc = completeWindow(days, zone).startUtc;
    void startUtc;
    const overlap = findOverlappingWindow({
      platform: row.platform,
      account: row.account,
      startUtc: `${row.start}T00:00:00.000Z`,
      endUtc: `${row.end}T23:59:59.999Z`,
    });
    return { platform: row.platform, overlapId: overlap?.id ?? null };
  });
  const id = randomId("imp");
  getReportingDb()
    .prepare(
      `INSERT INTO imports
        (id, platform, status, sha256, payload_json, reviewer, reason, overlap, created_at)
       VALUES (?, ?, 'preview', ?, ?, NULL, NULL, ?, ?)`,
    )
    .run(
      id,
      preview.rows[0]?.platform ?? "instagram",
      preview.sha256,
      JSON.stringify(preview.rows),
      overlaps.some((item) => item.overlapId) ? 1 : 0,
      new Date().toISOString(),
    );
  storePrivateEvidence({
    body: raw,
    mime: "text/plain",
    importId: id,
  });
  return { id, sha256: preview.sha256, rows: preview.rows, overlaps };
}

export function commitImport(input: {
  importId: string;
  reviewer: string;
  reason: string;
  supersede?: boolean;
  days: AudienceDays;
}) {
  refuseLiveConnectors();
  if (!input.reason.trim() || !input.reviewer.trim()) {
    throw new ReportingError("INVALID", "A reviewer and reason are required.");
  }
  if (!isAudienceDays(input.days)) {
    throw new ReportingError("INVALID_DAYS", "days must be 7, 30 or 90.");
  }
  const row = getReportingDb()
    .prepare(`SELECT * FROM imports WHERE id = ?`)
    .get(input.importId) as
    | {
        id: string;
        payload_json: string;
        sha256: string;
        status: string;
      }
    | undefined;
  if (!row || row.status !== "preview") {
    throw new ReportingError("NOT_FOUND", "Import preview not found.");
  }
  const rows = JSON.parse(row.payload_json) as Array<{
    platform: AudiencePlatform;
    account: string;
    metric: string;
    start: string;
    end: string;
    zone: string;
    value: number | null;
    definition: string;
  }>;
  const created: string[] = [];
  for (const item of rows) {
    if (item.metric !== "content_views") {
      continue;
    }
    const window = completeWindow(input.days, item.zone);
    const overlap = findOverlappingWindow({
      platform: item.platform,
      account: item.account,
      startUtc: window.startUtc,
      endUtc: window.endUtc,
    });
    if (overlap && !input.supersede) {
      throw new ReportingError(
        "CONFLICT",
        "An overlapping effective record already exists.",
      );
    }
    if (overlap && input.supersede) {
      updateWindow(overlap.id, {
        publication: "superseded",
        revision: overlap.revision + 1,
      });
    }
    const publishPermitted =
      item.platform !== "youtube" ? false : false;
    const record = draftWindow({
      platform: item.platform,
      account: item.account,
      days: input.days,
      zone: item.zone,
      value: item.value,
      quality: "exact",
      source: "Native import",
      sourceKind: item.platform === "youtube" ? "licensed_manual" : "import",
      definition: item.definition,
      checksum: row.sha256,
      publishPermitted,
      combinePermitted: false,
    });
    insertWindow(record);
    created.push(record.id);
  }
  getReportingDb()
    .prepare(
      `UPDATE imports SET status = 'committed', reviewer = ?, reason = ? WHERE id = ?`,
    )
    .run(input.reviewer, input.reason, input.importId);
  writeReportingAudit({
    id: randomId("aud"),
    actorId: input.reviewer,
    action: "reporting.import.commit",
    target: input.importId,
    outcome: "ok",
  });
  return { created };
}

export function applyReportAction(input: {
  id: string;
  action: "approve" | "hide" | "correct" | "delete";
  revision: number;
  actorId: string;
  reason?: string;
  value?: number | null;
  publishPermitted?: boolean;
  combinePermitted?: boolean;
}) {
  const window = getWindow(input.id);
  if (!window || window.fixture) {
    throw new ReportingError("NOT_FOUND", "Report not found.");
  }
  if (window.revision !== input.revision) {
    throw new ReportingError("CONFLICT", "The report revision has changed.");
  }
  if (input.action === "approve") {
    if (window.platform === "youtube" && window.sourceKind !== "licensed_manual") {
      throw new ReportingError(
        "FORBIDDEN",
        "YouTube Analytics cannot be approved for publication.",
      );
    }
    if (window.correctionOpen) {
      throw new ReportingError(
        "CONFLICT",
        "Resolve the open correction before approval.",
      );
    }
    const updated = updateWindow(window.id, {
      publication: "approved",
      publishPermitted: input.publishPermitted ?? window.platform !== "youtube",
      combinePermitted: Boolean(input.combinePermitted) && window.platform !== "youtube",
      revision: window.revision + 1,
    });
    if (window.platform !== "youtube") {
      updateConnection(window.platform, {
        state: "local",
        publishPermitted: true,
        lastSuccess: reportingNow().toISOString(),
      });
    }
    audit(input.actorId, "reporting.approve", window.id);
    return updated;
  }
  if (input.action === "hide") {
    const updated = updateWindow(window.id, {
      publication: "hidden",
      publishPermitted: false,
      combinePermitted: false,
      revision: window.revision + 1,
    });
    audit(input.actorId, "reporting.hide", window.id);
    return updated;
  }
  if (input.action === "delete") {
    const updated = updateWindow(window.id, {
      publication: "revoked",
      publishPermitted: false,
      combinePermitted: false,
      revision: window.revision + 1,
    });
    audit(input.actorId, "reporting.delete", window.id);
    return updated;
  }
  if (!input.reason?.trim()) {
    throw new ReportingError("INVALID", "A correction reason is required.");
  }
  const nextValue = input.value ?? null;
  const negative =
    window.value !== null && nextValue !== null && nextValue < window.value;
  getReportingDb()
    .prepare(
      `INSERT INTO corrections
        (id, window_id, previous_value, next_value, reason, actor_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      randomId("cor"),
      window.id,
      window.value,
      nextValue,
      input.reason,
      input.actorId,
      new Date().toISOString(),
    );
  const updated = updateWindow(window.id, {
    value: negative ? window.value : nextValue,
    correctionOpen: negative,
    coverageComplete: negative ? false : window.coverageComplete,
    missing: negative
      ? [...window.missing, "negative correction"]
      : window.missing,
    publication: "draft",
    publishPermitted: false,
    revision: window.revision + 1,
    quality: window.quality,
  });
  audit(input.actorId, "reporting.correct", window.id);
  return updated;
}

export function refreshConnection(platform: string) {
  refuseLiveConnectors();
  if (!isAudiencePlatform(platform)) {
    throw new ReportingError("NOT_FOUND", "Unknown platform.");
  }
  const now = reportingNow().toISOString();
  updateConnection(platform, {
    lastAttempt: now,
    missedRuns: 0,
    authFailed: false,
  });
  return getConnection(platform);
}

export function disconnectPlatform(platform: string, actorId: string) {
  if (!isAudiencePlatform(platform)) {
    throw new ReportingError("NOT_FOUND", "Unknown platform.");
  }
  updateConnection(platform, {
    state: "revoked",
    account: null,
    publishPermitted: false,
    combinePermitted: false,
    lastSuccess: null,
  });
  for (const window of listWindows().filter((item) => item.platform === platform)) {
    updateWindow(window.id, {
      publication: "revoked",
      publishPermitted: false,
      combinePermitted: false,
      revision: window.revision + 1,
    });
  }
  audit(actorId, "reporting.disconnect", platform);
  return getConnection(platform);
}

export function ingestLocalPayload(input: {
  platform: AudiencePlatform;
  account: string;
  days: AudienceDays;
  payload: unknown;
}) {
  refuseLiveConnectors();
  let value: number | null = null;
  let quality: MetricWindowRecord["quality"] = "exact";
  let sourceKind: MetricWindowRecord["sourceKind"] = "api";
  let missing: string[] = [];
  let coverageComplete = true;
  if (input.platform === "instagram") {
    const result = validateInstagramInsights(input.payload);
    value = result.value;
    coverageComplete = !result.unavailable;
    if (result.unavailable) {
      missing = ["provider empty or unavailable"];
      quality = "unknown";
    }
  } else if (input.platform === "threads") {
    const result = validateThreadsInsights(input.payload);
    value = result.value;
    quality = result.estimate ? "estimate" : "exact";
  } else if (input.platform === "tiktok") {
    const result = validateTikTokPayload(input.payload);
    value = result.value;
    quality = result.estimate ? "estimate" : "exact";
    sourceKind = result.estimate ? "counter_estimate" : "api";
  } else {
    const result = validateYouTubePayload(input.payload);
    value = result.value;
    missing = result.missing;
    coverageComplete = result.missing.length === 0 && result.value !== null;
    sourceKind = result.publicPublishable ? "licensed_manual" : "api";
  }
  const record = draftWindow({
    platform: input.platform,
    account: input.account,
    days: input.days,
    zone: PLATFORM_ZONE[input.platform],
    value,
    quality,
    source: "Local validated payload",
    sourceKind,
    definition: PLATFORM_DEFINITION[input.platform],
    missing,
    coverageComplete,
    publishPermitted: false,
    combinePermitted: false,
  });
  const overlap = findOverlappingWindow({
    platform: record.platform,
    account: record.account,
    startUtc: record.startUtc,
    endUtc: record.endUtc,
  });
  if (overlap) {
    throw new ReportingError(
      "CONFLICT",
      "An overlapping effective record already exists.",
    );
  }
  insertWindow(record);
  updateConnection(input.platform, {
    state: "local",
    account: input.account,
    lastAttempt: reportingNow().toISOString(),
  });
  return record;
}

export function ingestCounterEstimate(input: {
  platform: AudiencePlatform;
  account: string;
  days: AudienceDays;
}) {
  const window = completeWindow(input.days, PLATFORM_ZONE[input.platform]);
  const delta = estimatePeriodFromCounters({
    platform: input.platform,
    startUtc: window.startUtc,
    endUtc: window.endUtc,
    periodStartDate: window.startDate,
  });
  const record = draftWindow({
    platform: input.platform,
    account: input.account,
    days: input.days,
    zone: window.zone,
    value: delta.value,
    quality: delta.quality,
    source: "Counter snapshot estimate",
    sourceKind: "counter_estimate",
    definition: PLATFORM_DEFINITION[input.platform],
    missing: delta.missing,
    coverageComplete: delta.missing.length === 0,
    correctionOpen: delta.correctionOpen,
    publishPermitted: false,
    combinePermitted: false,
  });
  insertWindow(record);
  return record;
}

export function recordAudienceSnapshot(input: {
  platform: AudiencePlatform;
  account: string;
  value: number | null;
}) {
  insertSnapshot({
    id: randomId("snp"),
    platform: input.platform,
    account: input.account,
    kind: PLATFORM_AUDIENCE_KIND[input.platform],
    value: input.value,
    asOf: reportingNow().toISOString(),
    publication: "approved",
    fixture: false,
  });
}

export function attachEvidence(input: {
  windowId: string;
  body: string;
  mime: string;
}) {
  const window = getWindow(input.windowId);
  if (!window) {
    throw new ReportingError("NOT_FOUND", "Report not found.");
  }
  return storePrivateEvidence({
    body: input.body,
    mime: input.mime,
    windowId: input.windowId,
  });
}

export function markAuthFailure(platform: AudiencePlatform) {
  updateConnection(platform, {
    authFailed: true,
    state: "error",
    lastAttempt: reportingNow().toISOString(),
  });
}

export function markMissedRuns(platform: AudiencePlatform, missedRuns: number) {
  updateConnection(platform, { missedRuns });
}

export { acknowledgeAlert };

function draftWindow(input: {
  platform: AudiencePlatform;
  account: string;
  days: AudienceDays;
  zone: string;
  value: number | null;
  quality: MetricWindowRecord["quality"];
  source: string;
  sourceKind: MetricWindowRecord["sourceKind"];
  definition: string;
  checksum?: string | null;
  missing?: string[];
  coverageComplete?: boolean;
  correctionOpen?: boolean;
  publishPermitted: boolean;
  combinePermitted: boolean;
}): MetricWindowRecord {
  const window = completeWindow(input.days, input.zone);
  const now = reportingNow().toISOString();
  return {
    id: randomId("win"),
    platform: input.platform,
    account: input.account,
    metric: "content_views",
    definition: input.definition,
    definitionVersion: "1",
    startUtc: window.startUtc,
    endUtc: window.endUtc,
    startDate: window.startDate,
    endDate: window.endDate,
    zone: input.zone,
    days: input.days,
    value: input.value,
    quality: input.quality,
    coverageComplete: input.coverageComplete ?? input.value !== null,
    missing: input.missing ?? [],
    source: input.source,
    sourceKind: input.sourceKind,
    revision: 1,
    publication: "draft",
    publishPermitted: input.publishPermitted,
    combinePermitted: input.combinePermitted,
    lastSuccess: now,
    asOf: now,
    correctionOpen: input.correctionOpen ?? false,
    fixture: false,
    checksum: input.checksum ?? null,
  };
}

function listImports() {
  return getReportingDb()
    .prepare(
      `SELECT id, platform, status, sha256, overlap, created_at AS createdAt
       FROM imports ORDER BY created_at DESC`,
    )
    .all()
    .map((row) => {
      const item = row as {
        id: string;
        platform: AudiencePlatform;
        status: "preview" | "committed" | "rejected";
        sha256: string;
        overlap: number;
        createdAt: string;
      };
      return { ...item, overlap: Boolean(item.overlap) };
    });
}

function listCorrections(windowId: string) {
  return getReportingDb()
    .prepare(
      `SELECT id, previous_value AS previousValue, next_value AS nextValue,
              reason, actor_id AS actorId, created_at AS createdAt
       FROM corrections WHERE window_id = ? ORDER BY created_at DESC`,
    )
    .all(windowId);
}

function daysBetween(start: string, end: string): AudienceDays {
  const ms =
    Date.parse(`${end}T00:00:00.000Z`) - Date.parse(`${start}T00:00:00.000Z`);
  const days = Math.round(ms / 86_400_000) + 1;
  if (days === 7 || days === 30 || days === 90) {
    return days;
  }
  return 30;
}

function audit(actorId: string, action: string, target: string) {
  writeReportingAudit({
    id: randomId("aud"),
    actorId,
    action,
    target,
    outcome: "ok",
  });
}
