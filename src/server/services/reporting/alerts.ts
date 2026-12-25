import { getReportingDb } from "./db";
import { randomId } from "./ids";
import type { AlertRecord } from "./records";

const SAFE_SUMMARY = /^[A-Za-z0-9 .,'·:-]{8,180}$/;

export function enqueueAnalystAlert(input: {
  idempotencyKey: string;
  adminPath: string;
  summary: string;
  kind?: string;
  platform?: string | null;
}): { id: string } {
  if (
    !input.adminPath.startsWith("/admin/reports") ||
    /[\r\n]/.test(input.adminPath) ||
    /[\r\n]/.test(input.summary) ||
    !SAFE_SUMMARY.test(input.summary)
  ) {
    throw new Error("Analyst alert payload is invalid.");
  }
  const database = getReportingDb();
  const existing = database
    .prepare(`SELECT id FROM alerts WHERE idempotency_key = ?`)
    .get(input.idempotencyKey) as { id: string } | undefined;
  if (existing) {
    return { id: existing.id };
  }
  const id = randomId("alt");
  database
    .prepare(
      `INSERT INTO alerts
        (id, idempotency_key, kind, platform, admin_path, summary, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 'open', ?)`,
    )
    .run(
      id,
      input.idempotencyKey,
      input.kind ?? "reporting.alert",
      input.platform ?? null,
      input.adminPath,
      input.summary,
      new Date().toISOString(),
    );
  return { id };
}

export function listAnalystAlerts(): AlertRecord[] {
  return (
    getReportingDb()
      .prepare(
        `SELECT id, kind, platform, admin_path AS adminPath, summary, status,
                created_at AS createdAt
         FROM alerts
         ORDER BY created_at DESC`,
      )
      .all() as AlertRecord[]
  );
}

export function acknowledgeAlert(id: string): void {
  getReportingDb()
    .prepare(`UPDATE alerts SET status = 'acknowledged' WHERE id = ?`)
    .run(id);
}
