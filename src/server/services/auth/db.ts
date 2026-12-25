import type { DatabaseSync } from "node:sqlite";
import {
  getLocalDb,
  resetLocalDbForTests,
} from "@/server/adapters/local/db";
import { StaffAuthError } from "./errors";

const SCHEMA = `
CREATE TABLE IF NOT EXISTS staff_users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  totp_secret_enc TEXT NOT NULL,
  disabled INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS staff_roles (
  staff_id TEXT NOT NULL,
  role TEXT NOT NULL,
  PRIMARY KEY (staff_id, role),
  FOREIGN KEY (staff_id) REFERENCES staff_users(id)
);

CREATE TABLE IF NOT EXISTS staff_sessions (
  id TEXT PRIMARY KEY,
  staff_id TEXT NOT NULL,
  token_digest TEXT NOT NULL UNIQUE,
  assurance TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  revoked_at TEXT,
  FOREIGN KEY (staff_id) REFERENCES staff_users(id)
);

CREATE TABLE IF NOT EXISTS audit_events (
  id TEXT PRIMARY KEY,
  at TEXT NOT NULL,
  actor_id TEXT,
  action TEXT NOT NULL,
  target TEXT,
  outcome TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS staff_sessions_staff_id ON staff_sessions(staff_id);
CREATE INDEX IF NOT EXISTS audit_events_at ON audit_events(at);
`;

let migratedFor: DatabaseSync | null = null;

export function getAuthDb(): DatabaseSync {
  try {
    const database = getLocalDb();
    if (migratedFor !== database) {
      database.exec("PRAGMA foreign_keys = ON;");
      database.exec(SCHEMA);
      migratedFor = database;
    }
    return database;
  } catch {
    throw new StaffAuthError(
      "UNAVAILABLE",
      "Staff authentication is unavailable.",
    );
  }
}

export function resetAuthDbForTests(): void {
  migratedFor = null;
  resetLocalDbForTests();
}

export function writeAudit(event: {
  id: string;
  actorId: string | null;
  action: string;
  target: string | null;
  outcome: string;
}): void {
  const database = getAuthDb();
  database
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
