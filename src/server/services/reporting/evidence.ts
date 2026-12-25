import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ensureReportingDirs, evidenceDir } from "./config";
import { getReportingDb } from "./db";
import { ReportingError } from "./errors";
import { randomId, sha256Hex } from "./ids";
import type { EvidenceRecord } from "./records";

const MAX_EVIDENCE_BYTES = 256_000;

export function storePrivateEvidence(input: {
  body: string;
  mime: string;
  windowId?: string | null;
  importId?: string | null;
}): EvidenceRecord {
  ensureReportingDirs();
  const bytes = Buffer.from(input.body, "utf8");
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_EVIDENCE_BYTES) {
    throw new ReportingError("INVALID", "Evidence size is not allowed.");
  }
  const id = randomId("evd");
  const privateName = `${id}.bin`;
  mkdirSync(evidenceDir(), { recursive: true, mode: 0o700 });
  writeFileSync(join(evidenceDir(), privateName), bytes, { mode: 0o600 });
  const record: EvidenceRecord = {
    id,
    windowId: input.windowId ?? null,
    importId: input.importId ?? null,
    sha256: sha256Hex(bytes),
    mime: input.mime,
    byteSize: bytes.byteLength,
    createdAt: new Date().toISOString(),
  };
  getReportingDb()
    .prepare(
      `INSERT INTO evidence
        (id, window_id, import_id, sha256, mime, byte_size, private_name, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      record.id,
      record.windowId,
      record.importId,
      record.sha256,
      record.mime,
      record.byteSize,
      privateName,
      record.createdAt,
    );
  return record;
}

export function readPrivateEvidence(id: string): {
  record: EvidenceRecord;
  body: Buffer;
} {
  const row = getReportingDb()
    .prepare(
      `SELECT id, window_id AS windowId, import_id AS importId, sha256, mime,
              byte_size AS byteSize, private_name AS privateName, created_at AS createdAt
       FROM evidence WHERE id = ?`,
    )
    .get(id) as
    | (EvidenceRecord & { privateName: string })
    | undefined;
  if (!row) {
    throw new ReportingError("NOT_FOUND", "Evidence not found.");
  }
  const body = readFileSync(join(evidenceDir(), row.privateName));
  return {
    record: {
      id: row.id,
      windowId: row.windowId,
      importId: row.importId,
      sha256: row.sha256,
      mime: row.mime,
      byteSize: row.byteSize,
      createdAt: row.createdAt,
    },
    body,
  };
}

export function listEvidenceForWindow(windowId: string): EvidenceRecord[] {
  return getReportingDb()
    .prepare(
      `SELECT id, window_id AS windowId, import_id AS importId, sha256, mime,
              byte_size AS byteSize, created_at AS createdAt
       FROM evidence WHERE window_id = ? ORDER BY created_at DESC`,
    )
    .all(windowId) as EvidenceRecord[];
}

export function purgeEvidence(id: string): void {
  getReportingDb().prepare(`DELETE FROM evidence WHERE id = ?`).run(id);
}
