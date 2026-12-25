import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { journalInstagramSqlitePath } from "./config";
import { JournalInstagramError } from "./errors";

let db: DatabaseSync | null = null;
let openedPath: string | null = null;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS journal_instagram_connection (
  id TEXT PRIMARY KEY,
  account TEXT,
  user_id TEXT,
  state TEXT NOT NULL,
  last_success TEXT,
  last_attempt TEXT,
  missed_runs INTEGER NOT NULL DEFAULT 0,
  auth_failed INTEGER NOT NULL DEFAULT 0,
  publish_permitted INTEGER NOT NULL DEFAULT 0,
  token_expires_at TEXT,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS journal_instagram_posts (
  id TEXT PRIMARY KEY,
  media_type TEXT NOT NULL,
  owner_id TEXT NOT NULL,
  username TEXT NOT NULL,
  caption TEXT,
  timestamp TEXT NOT NULL,
  permalink TEXT NOT NULL,
  display_permitted INTEGER NOT NULL DEFAULT 0,
  withheld_reason TEXT,
  derivative_name TEXT,
  mime TEXT,
  sha256 TEXT,
  byte_size INTEGER,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS journal_instagram_audit (
  id TEXT PRIMARY KEY,
  at TEXT NOT NULL,
  actor_id TEXT,
  action TEXT NOT NULL,
  target TEXT,
  outcome TEXT NOT NULL
);
`;

export function getJournalInstagramDb(): DatabaseSync {
  const path = journalInstagramSqlitePath();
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
    seedConnection(next);
    return next;
  } catch {
    throw new JournalInstagramError(
      "UNAVAILABLE",
      "Journal Instagram storage is unavailable.",
    );
  }
}

function seedConnection(database: DatabaseSync): void {
  database
    .prepare(
      `INSERT OR IGNORE INTO journal_instagram_connection
        (id, account, user_id, state, last_success, last_attempt, missed_runs,
         auth_failed, publish_permitted, token_expires_at, updated_at)
       VALUES ('instagram', NULL, NULL, 'disconnected', NULL, NULL, 0, 0, 0, NULL, ?)`,
    )
    .run(new Date().toISOString());
}

export function resetJournalInstagramDbForTests(): void {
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

export function writeJournalInstagramAudit(event: {
  id: string;
  actorId: string | null;
  action: string;
  target: string | null;
  outcome: string;
}): void {
  getJournalInstagramDb()
    .prepare(
      `INSERT INTO journal_instagram_audit (id, at, actor_id, action, target, outcome)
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
