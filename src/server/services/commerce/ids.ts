import { createHash, randomBytes } from "node:crypto";

export function opaqueId(prefix: string): string {
  return `${prefix}_${randomBytes(16).toString("hex")}`;
}

export function requestDigest(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

export function nowIso(now: Date = new Date()): string {
  return now.toISOString();
}
