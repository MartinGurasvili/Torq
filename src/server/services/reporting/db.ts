import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { reportingSqlitePath } from "./config";
import { ReportingError } from "./errors";

let db: DatabaseSync | null = null;
let openedPath: string | null = null;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS connections (
  platform TEXT PRIMARY KEY,
  account TEXT,
  state TEXT NOT NULL,
  last_success TEXT,
  last_attempt TEXT,
  missed_runs INTEGER NOT NULL DEFAULT 0,
  auth_failed INTEGER NOT NULL DEFAULT 0,
  publish_permitted INTEGER NOT NULL DEFAULT 0,
  combine_permitted INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS metric_windows (
  id TEXT PRIMARY KEY,
  platform TEXT NOT NULL,
  account TEXT NOT NULL,
  metric TEXT NOT NULL,
  definition TEXT NOT NULL,
  definition_version TEXT NOT NULL,
  start_utc TEXT NOT NULL,
  end_utc TEXT NOT NULL,
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  zone TEXT NOT NULL,
  days INTEGER NOT NULL,
  value INTEGER,
  quality TEXT NOT NULL,
  coverage_complete INTEGER NOT NULL,
  missing_json TEXT NOT NULL,
  source TEXT NOT NULL,
  source_kind TEXT NOT NULL,
  revision INTEGER NOT NULL,
  publication TEXT NOT NULL,
  publish_permitted INTEGER NOT NULL,
  combine_permitted INTEGER NOT NULL,
  last_success TEXT,
  as_of TEXT,
  correction_open INTEGER NOT NULL DEFAULT 0,
  fixture INTEGER NOT NULL DEFAULT 0,
  checksum TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS audience_snapshots (
  id TEXT PRIMARY KEY,
  platform TEXT NOT NULL,
  account TEXT NOT NULL,
  kind TEXT NOT NULL,
  value INTEGER,
  as_of TEXT NOT NULL,
  publication TEXT NOT NULL,
  fixture INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS evidence (
  id TEXT PRIMARY KEY,
  window_id TEXT,
  import_id TEXT,
  sha256 TEXT NOT NULL,
  mime TEXT NOT NULL,
  byte_size INTEGER NOT NULL,
  private_name TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS imports (
  id TEXT PRIMARY KEY,
  platform TEXT NOT NULL,
  status TEXT NOT NULL,
  sha256 TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  reviewer TEXT,
  reason TEXT,
  overlap INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS corrections (
  id TEXT PRIMARY KEY,
  window_id TEXT NOT NULL,
  previous_value INTEGER,
  next_value INTEGER,
  reason TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS alerts (
  id TEXT PRIMARY KEY,
  idempotency_key TEXT NOT NULL UNIQUE,
  kind TEXT NOT NULL,
  platform TEXT,
  admin_path TEXT NOT NULL,
  summary TEXT NOT NULL,
  status TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS posts (
  platform TEXT NOT NULL,
  post_id TEXT NOT NULL,
  created_on TEXT,
  state TEXT NOT NULL,
  PRIMARY KEY (platform, post_id)
);

CREATE TABLE IF NOT EXISTS counter_samples (
  id TEXT PRIMARY KEY,
  platform TEXT NOT NULL,
  post_id TEXT NOT NULL,
  observed_at TEXT NOT NULL,
  value INTEGER NOT NULL,
  UNIQUE (platform, post_id, observed_at)
);

CREATE TABLE IF NOT EXISTS website_windows (
  id TEXT PRIMARY KEY,
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  days INTEGER NOT NULL,
  value INTEGER,
  status TEXT NOT NULL,
  last_success TEXT,
  fixture INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS audit_events (
  id TEXT PRIMARY KEY,
  at TEXT NOT NULL,
  actor_id TEXT,
  action TEXT NOT NULL,
  target TEXT,
  outcome TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS metric_windows_platform_days
  ON metric_windows(platform, days, publication);
CREATE INDEX IF NOT EXISTS alerts_status ON alerts(status, created_at);
`;

export function getReportingDb(): DatabaseSync {
  const path = reportingSqlitePath();
  if (db && openedPath === path) {
    return db;
  }
  if (db) {
    try {
      db.close();
    } catch {
      // reopen against the new path
    }
    db = null;
  }
  try {
    if (path !== ":memory:") {
      mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    }
    const next = new DatabaseSync(path);
    next.exec("PRAGMA foreign_keys = ON;");
    next.exec("PRAGMA journal_mode = WAL;");
    next.exec(SCHEMA);
    db = next;
    openedPath = path;
    seedConnections(next);
    return next;
  } catch {
    throw new ReportingError(
      "UNAVAILABLE",
      "Reporting storage is unavailable.",
    );
  }
}

function seedConnections(database: DatabaseSync): void {
  const now = new Date().toISOString();
  const insert = database.prepare(
    `INSERT OR IGNORE INTO connections
      (platform, account, state, last_success, last_attempt, missed_runs, auth_failed,
       publish_permitted, combine_permitted, updated_at)
     VALUES (?, NULL, 'disconnected', NULL, NULL, 0, 0, 0, 0, ?)`,
  );
  for (const platform of ["instagram", "tiktok", "youtube", "threads"]) {
    insert.run(platform, now);
  }
}

export function withReportingTransaction<T>(fn: (database: DatabaseSync) => T): T {
  const database = getReportingDb();
  database.exec("BEGIN IMMEDIATE");
  try {
    const result = fn(database);
    database.exec("COMMIT");
    return result;
  } catch (error) {
    try {
      database.exec("ROLLBACK");
    } catch {
      // ignore rollback failure
    }
    throw error;
  }
}

export function resetReportingDbForTests(): void {
  if (db) {
    try {
      db.close();
    } catch {
      // ignore close errors in tests
    }
  }
  db = null;
  openedPath = null;
}

export function writeReportingAudit(event: {
  id: string;
  actorId: string | null;
  action: string;
  target: string | null;
  outcome: string;
}): void {
  getReportingDb()
    .prepare(
      `INSERT INTO audit_events (id, at, actor_id, action, target, outcome)
       VALUES (?, ?, ?, ?, ?, ?)`,
    )
    .run(
      event.id,
      new Date().toISOString(),
      event.actorId,
      event.action,
      event.target,
      event.outcome,
    );
}
