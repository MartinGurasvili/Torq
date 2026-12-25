import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { randomBytes } from "node:crypto";
import { StaffAuthError } from "./errors";

export const STAFF_COOKIE = "torq_staff";
export const STAFF_SESSION_TTL_MS = 8 * 60 * 60 * 1000;
export const STAFF_PASSWORD_TTL_MS = 10 * 60 * 1000;

export type AppMode = "local" | "test" | "production";

export function appMode(): AppMode {
  const raw = (process.env.APP_MODE ?? process.env.NODE_ENV ?? "local").toLowerCase();
  if (raw === "production") {
    return "production";
  }
  if (raw === "test") {
    return "test";
  }
  return "local";
}

export function isLocalLike(): boolean {
  return appMode() !== "production";
}

function configuredPath(name: string): string | undefined {
  const value = process.env[name]?.trim();
  return value ? value : undefined;
}

export function dataDir(): string {
  return configuredPath("TORQ_DATA_DIR") ?? join(process.cwd(), "data");
}

export function sqlitePath(): string {
  return configuredPath("TORQ_SQLITE_PATH") ?? join(dataDir(), "torq.sqlite");
}

function readOrCreateLocalSecret(fileName: string): string {
  const path = join(dataDir(), fileName);
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  if (existsSync(path)) {
    const existing = readFileSync(path, "utf8").trim();
    if (existing.length >= 32) {
      return existing;
    }
  }
  const generated = randomBytes(48).toString("base64url");
  writeFileSync(path, `${generated}\n`, { encoding: "utf8", mode: 0o600 });
  return generated;
}

export function sessionSecret(): string {
  const fromEnv = process.env.SESSION_SECRET?.trim();
  if (fromEnv && fromEnv.length >= 32) {
    return fromEnv;
  }
  if (isLocalLike()) {
    return readOrCreateLocalSecret("session-secret");
  }
  throw new StaffAuthError(
    "UNAVAILABLE",
    "Staff authentication is unavailable.",
  );
}

export function tokenKey(): string {
  const fromEnv = process.env.TOKEN_KEY_REF?.trim();
  if (fromEnv && fromEnv.length >= 32) {
    return fromEnv;
  }
  if (isLocalLike()) {
    return readOrCreateLocalSecret("token-key");
  }
  throw new StaffAuthError(
    "UNAVAILABLE",
    "Staff authentication is unavailable.",
  );
}

export function cookieSecure(): boolean {
  return appMode() === "production" || process.env.TORQ_COOKIE_SECURE === "1";
}

export function allowedOrigins(): string[] {
  const configured = process.env.TORQ_SITE_ORIGIN?.trim();
  if (configured) {
    return [configured.replace(/\/$/, "")];
  }
  if (isLocalLike()) {
    return [
      "http://localhost:3000",
      "http://127.0.0.1:3000",
      "http://localhost:3001",
      "http://127.0.0.1:3001",
    ];
  }
  return [];
}
