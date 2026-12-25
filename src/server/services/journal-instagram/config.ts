import { mkdirSync } from "node:fs";
import { join } from "node:path";

export type JournalInstagramConnectionState =
  | "disconnected"
  | "local"
  | "revoked"
  | "error";

/** Names required before any live Graph media read. Values stay in the environment. */
export const JOURNAL_INSTAGRAM_LIVE_CREDENTIAL_NAMES = [
  "INSTAGRAM_ACCESS_TOKEN",
  "INSTAGRAM_USER_ID",
] as const;

/** Additional Meta app names used for token lifetime checks. Never logged. */
export const JOURNAL_INSTAGRAM_APP_CREDENTIAL_NAMES = [
  "INSTAGRAM_APP_ID",
  "INSTAGRAM_APP_SECRET",
] as const;

export const INSTAGRAM_GRAPH_HOST = "graph.instagram.com";
export const INSTAGRAM_GRAPH_VERSION = "v21.0";
export const INSTAGRAM_MEDIA_FIELDS = [
  "id",
  "caption",
  "media_type",
  "media_url",
  "permalink",
  "timestamp",
  "username",
  "owner",
].join(",");

export const MAX_DERIVATIVE_BYTES = 8 * 1024 * 1024;

export function appMode(): "local" | "test" | "production" {
  const raw = (
    process.env.APP_MODE ??
    process.env.NODE_ENV ??
    "local"
  ).toLowerCase();
  if (raw === "production") {
    return "production";
  }
  if (raw === "test") {
    return "test";
  }
  return "local";
}

export function fixturesAllowed(): boolean {
  if (appMode() === "production") {
    return false;
  }
  if (process.env.NODE_ENV === "production" && appMode() !== "test") {
    return false;
  }
  return true;
}

function configuredPath(name: string): string | undefined {
  const value = process.env[name]?.trim();
  return value ? value : undefined;
}

export function dataDir(): string {
  return configuredPath("TORQ_DATA_DIR") ?? join(process.cwd(), "data");
}

export function journalInstagramSqlitePath(): string {
  const configured = configuredPath("TORQ_JOURNAL_INSTAGRAM_SQLITE_PATH");
  if (configured) {
    return configured;
  }
  if (appMode() === "test") {
    return ":memory:";
  }
  return join(dataDir(), "journal-instagram.sqlite");
}

export function journalInstagramDerivativeDir(): string {
  return join(dataDir(), "journal-instagram-derivatives");
}

export function ensureJournalInstagramDirs(): void {
  mkdirSync(dataDir(), { recursive: true, mode: 0o700 });
  mkdirSync(journalInstagramDerivativeDir(), { recursive: true, mode: 0o700 });
}

function envValue(name: string): string | null {
  const value = process.env[name];
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function journalInstagramCredentialNamesMissing(): string[] {
  return JOURNAL_INSTAGRAM_LIVE_CREDENTIAL_NAMES.filter(
    (name) => envValue(name) === null,
  );
}

export function journalInstagramAccessToken(): string | null {
  return envValue("INSTAGRAM_ACCESS_TOKEN");
}

export function journalInstagramUserId(): string | null {
  return envValue("INSTAGRAM_USER_ID");
}

export function journalInstagramTokenExpiresAt(): string | null {
  return envValue("INSTAGRAM_TOKEN_EXPIRES_AT");
}

export function journalNow(): Date {
  const raw = process.env.TORQ_JOURNAL_INSTAGRAM_NOW?.trim();
  if (raw) {
    const parsed = new Date(raw);
    if (!Number.isNaN(parsed.getTime())) {
      return parsed;
    }
  }
  return new Date();
}
