import { mkdirSync } from "node:fs";
import { join } from "node:path";

export type AppMode = "local" | "test" | "production";

export function appMode(): AppMode {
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

export function dataDir(): string {
  const configured = process.env.TORQ_DATA_DIR?.trim();
  return configured ? configured : join(process.cwd(), "data");
}

export function enquiriesSqlitePath(): string {
  if (process.env.TORQ_ENQUIRIES_SQLITE_PATH) {
    return process.env.TORQ_ENQUIRIES_SQLITE_PATH;
  }
  if (appMode() === "test" && process.env.TORQ_ENQUIRIES_SQLITE_PATH !== "") {
    return process.env.TORQ_ENQUIRIES_SQLITE_PATH ?? ":memory:";
  }
  return join(dataDir(), "enquiries.sqlite");
}

export function enquiryKeyPath(): string {
  return join(dataDir(), "enquiry-key");
}

export function ensureDataDir(): void {
  mkdirSync(dataDir(), { recursive: true, mode: 0o700 });
}

export const MAX_BODY_BYTES = 32_768;
export const RATE_LIMIT_MAX = 8;
export const RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000;
export const FINGERPRINT_TTL_MS = 15 * 60 * 1000;
export const IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000;
export const NOTIFY_MAX_ATTEMPTS = 6;
export const PURGE_AFTER_MS = 365 * 24 * 60 * 60 * 1000;
