import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { randomId } from "@/server/services/auth/crypto";
import type { StaffPrincipal } from "@/server/services/auth";
import { writeAudit } from "@/server/services/auth/db";
import { editorialDataDir, getEditorialDb } from "./db";
import { EditorialError } from "./errors";

const MAX_BYTES = 8 * 1024 * 1024;
const ALLOWED = new Map<string, string>([
  ["image/jpeg", "jpg"],
  ["image/png", "png"],
  ["image/webp", "webp"],
  ["image/svg+xml", "svg"],
]);

function quarantineDir(): string {
  const dir = join(editorialDataDir(), "uploads", "quarantine");
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  return dir;
}

function sniffMime(bytes: Buffer): string | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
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
  const head = bytes.subarray(0, 256).toString("utf8").trimStart();
  if (head.startsWith("<svg") || head.startsWith("<?xml")) {
    if (/<script/i.test(head) || /onload=/i.test(head)) {
      return null;
    }
    return "image/svg+xml";
  }
  return null;
}

export function startUpload(input: {
  actor: StaffPrincipal;
  originalName: string;
  mime: string;
  byteSize: number;
}) {
  if (!ALLOWED.has(input.mime)) {
    throw new EditorialError("INVALID", "Unsupported upload type.", {
      mime: "Use JPEG, PNG, WebP or SVG.",
    });
  }
  if (input.byteSize <= 0 || input.byteSize > MAX_BYTES) {
    throw new EditorialError("INVALID", "Upload exceeds the local size limit.", {
      byteSize: "Maximum 8 MiB.",
    });
  }
  const id = randomId("upl");
  const now = Date.now();
  getEditorialDb()
    .prepare(
      `INSERT INTO editorial_upload_intents
        (id, staff_id, original_name, declared_mime, max_bytes, status, asset_id, created_at, expires_at)
       VALUES (?, ?, ?, ?, ?, 'pending', NULL, ?, ?)`,
    )
    .run(
      id,
      input.actor.id,
      input.originalName.slice(0, 180),
      input.mime,
      MAX_BYTES,
      new Date(now).toISOString(),
      new Date(now + 15 * 60 * 1000).toISOString(),
    );
  writeAudit({
    id: randomId("aud"),
    actorId: input.actor.id,
    action: "editorial.upload.start",
    target: id,
    outcome: "pending",
  });
  return {
    intentId: id,
    uploadPath: `/api/v1/admin/assets/${id}`,
    maxBytes: MAX_BYTES,
    expiresAt: new Date(now + 15 * 60 * 1000).toISOString(),
  };
}

export function storeUploadBytes(input: {
  actor: StaffPrincipal;
  intentId: string;
  bytes: Buffer;
}) {
  const intent = getEditorialDb()
    .prepare(`SELECT * FROM editorial_upload_intents WHERE id = ?`)
    .get(input.intentId) as Record<string, unknown> | undefined;
  if (!intent || String(intent.staff_id) !== input.actor.id) {
    throw new EditorialError("NOT_FOUND", "Upload intent not found.");
  }
  if (Date.parse(String(intent.expires_at)) <= Date.now()) {
    throw new EditorialError("INVALID", "Upload intent expired.");
  }
  if (input.bytes.length > Number(intent.max_bytes)) {
    throw new EditorialError("INVALID", "Upload exceeds the local size limit.");
  }
  const path = join(quarantineDir(), `${input.intentId}.bin`);
  writeFileSync(path, input.bytes, { mode: 0o600 });
  getEditorialDb()
    .prepare(
      `UPDATE editorial_upload_intents SET status = 'uploaded' WHERE id = ?`,
    )
    .run(input.intentId);
  return { intentId: input.intentId, bytes: input.bytes.length };
}

export function completeUpload(input: {
  actor: StaffPrincipal;
  intentId: string;
}) {
  const intent = getEditorialDb()
    .prepare(`SELECT * FROM editorial_upload_intents WHERE id = ?`)
    .get(input.intentId) as Record<string, unknown> | undefined;
  if (!intent || String(intent.staff_id) !== input.actor.id) {
    throw new EditorialError("NOT_FOUND", "Upload intent not found.");
  }
  const path = join(quarantineDir(), `${input.intentId}.bin`);
  if (!existsSync(path)) {
    throw new EditorialError("INVALID", "Upload is incomplete.");
  }
  const bytes = readFileSync(path);
  const mime = sniffMime(bytes);
  if (!mime || mime !== String(intent.declared_mime)) {
    getEditorialDb()
      .prepare(
        `UPDATE editorial_upload_intents SET status = 'rejected' WHERE id = ?`,
      )
      .run(input.intentId);
    throw new EditorialError("INVALID", "File signature does not match the declared type.");
  }
  const assetId = randomId("ast");
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  const now = new Date().toISOString();
  getEditorialDb()
    .prepare(
      `INSERT INTO editorial_assets (
        id, private_key, original_name, mime, byte_size, sha256, width, height,
        status, alt, credit, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, NULL, NULL, 'quarantine', NULL, NULL, ?, ?)`,
    )
    .run(
      assetId,
      path,
      String(intent.original_name),
      mime,
      bytes.length,
      sha256,
      now,
      now,
    );
  getEditorialDb()
    .prepare(
      `UPDATE editorial_upload_intents SET status = 'quarantine', asset_id = ? WHERE id = ?`,
    )
    .run(assetId, input.intentId);
  writeAudit({
    id: randomId("aud"),
    actorId: input.actor.id,
    action: "editorial.upload.complete",
    target: assetId,
    outcome: "quarantine",
  });
  return {
    assetId,
    status: "quarantine" as const,
    mime,
    byteSize: bytes.length,
    sha256,
  };
}

export function listQuarantineAssets() {
  return getEditorialDb()
    .prepare(
      `SELECT id, original_name, mime, byte_size, status, alt, credit, created_at
       FROM editorial_assets ORDER BY created_at DESC`,
    )
    .all() as Array<Record<string, unknown>>;
}
