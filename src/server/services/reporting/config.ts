import { mkdirSync } from "node:fs";
import { join } from "node:path";

export type AppMode = "local" | "test" | "production";

export const AUDIENCE_PLATFORMS = [
  "instagram",
  "tiktok",
  "youtube",
  "threads",
] as const;

export const STALE_AFTER_MS = 48 * 60 * 60 * 1000;
export const DISPLAY_ZONE = "Europe/London";
export const COMBINED_NOTE =
  "Repeat views and the same viewer across platforms may count more than once. This is not unique reach.";
export const WEBSITE_NOTE =
  "Website page views stay separate from platform content views and are not added to them.";

/** Reporting live-connector names only. Journal media uses INSTAGRAM_ACCESS_TOKEN separately. */
const LIVE_CREDENTIAL_NAMES = [
  "THREADS_ACCESS_TOKEN",
  "THREADS_APP_SECRET",
  "TIKTOK_ACCESS_TOKEN",
  "TIKTOK_CLIENT_SECRET",
  "TIKTOK_CLIENT_KEY",
  "YOUTUBE_CLIENT_SECRET",
  "YOUTUBE_REFRESH_TOKEN",
  "YOUTUBE_API_KEY",
  "GOOGLE_CLIENT_SECRET",
  "GOOGLE_REFRESH_TOKEN",
] as const;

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

function configuredPath(name: string): string | undefined {
  const value = process.env[name]?.trim();
  return value ? value : undefined;
}

export function dataDir(): string {
  return configuredPath("TORQ_DATA_DIR") ?? join(process.cwd(), "data");
}

export function reportingSqlitePath(): string {
  const configured = configuredPath("TORQ_REPORTING_SQLITE_PATH");
  if (configured) {
    return configured;
  }
  if (appMode() === "test") {
    return ":memory:";
  }
  return join(dataDir(), "reporting.sqlite");
}

export function evidenceDir(): string {
  return join(dataDir(), "reporting-evidence");
}

export function ensureReportingDirs(): void {
  mkdirSync(dataDir(), { recursive: true, mode: 0o700 });
  mkdirSync(evidenceDir(), { recursive: true, mode: 0o700 });
}

export function liveCredentialNamesPresent(): string[] {
  return LIVE_CREDENTIAL_NAMES.filter((name) => {
    const value = process.env[name];
    return typeof value === "string" && value.trim().length > 0;
  });
}

export function reportingNow(): Date {
  const raw = process.env.TORQ_REPORTING_NOW?.trim();
  if (raw) {
    const parsed = new Date(raw);
    if (!Number.isNaN(parsed.getTime())) {
      return parsed;
    }
  }
  return new Date();
}
