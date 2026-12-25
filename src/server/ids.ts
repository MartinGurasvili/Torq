import { createHash, randomBytes } from "node:crypto";

export function randomId(prefix: string): string {
  return `${prefix}_${randomBytes(12).toString("hex")}`;
}

export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString("base64url");
}

export function sha256Hex(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export function nowIso(): string {
  return new Date().toISOString();
}

export function addHoursIso(hours: number, from = Date.now()): string {
  return new Date(from + hours * 60 * 60 * 1000).toISOString();
}
