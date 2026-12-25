import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
} from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { EnquiryError } from "./errors";
import {
  appMode,
  enquiryKeyPath,
  ensureDataDir,
} from "./config";

const IV_LEN = 12;
const TAG_LEN = 16;

function keyBytes(): Buffer {
  const fromEnv = process.env.TORQ_ENQUIRY_KEY?.trim();
  if (fromEnv && fromEnv.length >= 32) {
    return createHash("sha256").update(fromEnv).digest();
  }
  if (appMode() === "production") {
    throw new EnquiryError(
      "UNAVAILABLE",
      "Enquiry storage is unavailable.",
    );
  }
  ensureDataDir();
  const path = enquiryKeyPath();
  if (existsSync(path)) {
    const existing = readFileSync(path, "utf8").trim();
    if (existing.length >= 32) {
      return createHash("sha256").update(existing).digest();
    }
  }
  const generated = randomBytes(48).toString("base64url");
  writeFileSync(path, `${generated}\n`, { encoding: "utf8", mode: 0o600 });
  return createHash("sha256").update(generated).digest();
}

export function encryptText(plain: string): string {
  const iv = randomBytes(IV_LEN);
  const cipher = createCipheriv("aes-256-gcm", keyBytes(), iv);
  const encrypted = Buffer.concat([
    cipher.update(plain, "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, encrypted]).toString("base64url");
}

export function decryptText(payload: string): string {
  const buf = Buffer.from(payload, "base64url");
  if (buf.length < IV_LEN + TAG_LEN) {
    throw new EnquiryError("UNAVAILABLE", "Enquiry storage is unavailable.");
  }
  const iv = buf.subarray(0, IV_LEN);
  const tag = buf.subarray(IV_LEN, IV_LEN + TAG_LEN);
  const encrypted = buf.subarray(IV_LEN + TAG_LEN);
  const decipher = createDecipheriv("aes-256-gcm", keyBytes(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([
    decipher.update(encrypted),
    decipher.final(),
  ]).toString("utf8");
}

export function sha256Hex(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export function hmacHex(value: string): string {
  return createHmac("sha256", keyBytes()).update(value).digest("hex");
}

export function randomId(prefix: string): string {
  return `${prefix}_${randomBytes(12).toString("hex")}`;
}

export function randomReceipt(): string {
  return `rcpt_${randomBytes(18).toString("base64url")}`;
}

export function hashNetworkSignal(value: string): string {
  return hmacHex(`net:${value}`).slice(0, 32);
}
