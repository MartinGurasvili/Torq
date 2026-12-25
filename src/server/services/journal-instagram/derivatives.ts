import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  ensureJournalInstagramDirs,
  journalInstagramDerivativeDir,
  MAX_DERIVATIVE_BYTES,
} from "./config";
import { JournalInstagramError } from "./errors";

const ALLOWED = new Map<string, string>([
  ["image/jpeg", "jpg"],
  ["image/png", "png"],
  ["image/webp", "webp"],
]);

export function sniffImageMime(bytes: Buffer): string | null {
  if (
    bytes.length >= 3 &&
    bytes[0] === 0xff &&
    bytes[1] === 0xd8 &&
    bytes[2] === 0xff
  ) {
    return "image/jpeg";
  }
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    return "image/png";
  }
  if (
    bytes.length >= 12 &&
    bytes.toString("ascii", 0, 4) === "RIFF" &&
    bytes.toString("ascii", 8, 12) === "WEBP"
  ) {
    return "image/webp";
  }
  return null;
}

export function storeJournalInstagramDerivative(
  postId: string,
  bytes: Buffer,
): { name: string; mime: string; sha256: string; byteSize: number } {
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_DERIVATIVE_BYTES) {
    throw new JournalInstagramError(
      "INVALID",
      "Instagram image size is not allowed.",
    );
  }
  const mime = sniffImageMime(bytes);
  if (!mime || !ALLOWED.has(mime)) {
    throw new JournalInstagramError(
      "INVALID",
      "Instagram derivative must be JPEG, PNG or WebP.",
    );
  }
  ensureJournalInstagramDirs();
  const name = `${safePostId(postId)}.bin`;
  writeFileSync(join(journalInstagramDerivativeDir(), name), bytes, {
    mode: 0o600,
  });
  return {
    name,
    mime,
    sha256: createHash("sha256").update(bytes).digest("hex"),
    byteSize: bytes.byteLength,
  };
}

export function readJournalInstagramDerivative(name: string): Buffer {
  const path = join(journalInstagramDerivativeDir(), name);
  if (!existsSync(path)) {
    throw new JournalInstagramError("NOT_FOUND", "Image not found.");
  }
  return readFileSync(path);
}

function safePostId(postId: string): string {
  if (!/^[A-Za-z0-9_-]{1,80}$/.test(postId)) {
    throw new JournalInstagramError("INVALID", "Instagram media id is invalid.");
  }
  return postId;
}
