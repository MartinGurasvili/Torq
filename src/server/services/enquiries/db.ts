import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { enquiriesSqlitePath } from "./config";
import { EnquiryError } from "./errors";

let db: DatabaseSync | null = null;
let openedPath: string | null = null;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS enquiries (
  id TEXT PRIMARY KEY,
  receipt TEXT NOT NULL UNIQUE,
  name_enc TEXT NOT NULL,
  email_enc TEXT NOT NULL,
  company_enc TEXT NOT NULL,
  brief_enc TEXT NOT NULL,
  budget_pence INTEGER,
  dates_json TEXT,
  channels_json TEXT NOT NULL,
  placements_json TEXT NOT NULL,
  state TEXT NOT NULL,
  revision INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  purge_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS enquiry_events (
  id TEXT PRIMARY KEY,
  enquiry_id TEXT NOT NULL,
  from_state TEXT,
  to_state TEXT NOT NULL,
  actor TEXT NOT NULL,
  at TEXT NOT NULL,
  revision INTEGER NOT NULL,
  FOREIGN KEY (enquiry_id) REFERENCES enquiries(id)
);

CREATE TABLE IF NOT EXISTS idempotency (
  key TEXT PRIMARY KEY,
  request_digest TEXT NOT NULL,
  receipt TEXT NOT NULL,
  enquiry_id TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS fingerprints (
  digest TEXT PRIMARY KEY,
  receipt TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS rate_buckets (
  bucket TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  reset_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS outbox (
  id TEXT PRIMARY KEY,
  op_key TEXT NOT NULL UNIQUE,
  kind TEXT NOT NULL,
  enquiry_id TEXT,
  admin_path TEXT NOT NULL,
  summary TEXT NOT NULL,
  status TEXT NOT NULL,
  attempts INTEGER NOT NULL,
  next_at TEXT NOT NULL,
  last_error TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS notification_attempts (
  id TEXT PRIMARY KEY,
  outbox_id TEXT NOT NULL,
  attempt INTEGER NOT NULL,
  status TEXT NOT NULL,
  at TEXT NOT NULL,
  detail TEXT,
  FOREIGN KEY (outbox_id) REFERENCES outbox(id)
);

CREATE TABLE IF NOT EXISTS local_inbox (
  delivery_id TEXT PRIMARY KEY,
  outbox_id TEXT NOT NULL UNIQUE,
  admin_path TEXT NOT NULL,
  summary TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS enquiries_created_at ON enquiries(created_at);
CREATE INDEX IF NOT EXISTS enquiry_events_enquiry_id ON enquiry_events(enquiry_id);
CREATE INDEX IF NOT EXISTS outbox_status_next ON outbox(status, next_at);
`;

export function getEnquiriesDb(): DatabaseSync {
  const path = enquiriesSqlitePath();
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
    return next;
  } catch {
    throw new EnquiryError("UNAVAILABLE", "Enquiry storage is unavailable.");
  }
}

export function withTransaction<T>(fn: (database: DatabaseSync) => T): T {
  const database = getEnquiriesDb();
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

export function resetEnquiriesDbForTests(): void {
  if (db) {
    try {
      db.close();
    } catch {
      // ignore
    }
  }
  db = null;
  openedPath = null;
}

export function purgeExpiredAntiSpam(nowIso: string): void {
  const database = getEnquiriesDb();
  database.prepare(`DELETE FROM fingerprints WHERE expires_at <= ?`).run(nowIso);
  database.prepare(`DELETE FROM rate_buckets WHERE reset_at <= ?`).run(nowIso);
}
