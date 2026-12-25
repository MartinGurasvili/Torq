import type { EnquiryReceipt, EnquirySubmitRequest } from "@/contracts/audience";
import {
  FINGERPRINT_TTL_MS,
  PURGE_AFTER_MS,
  RATE_LIMIT_MAX,
  RATE_LIMIT_WINDOW_MS,
} from "./config";
import { hashNetworkSignal, hmacHex, randomId, randomReceipt, encryptText, sha256Hex } from "./crypto";
import { getEnquiriesDb, purgeExpiredAntiSpam, withTransaction } from "./db";
import { EnquiryError } from "./errors";
import { processNotificationQueue } from "./notifications";
import { canonicalSubmitDigest, parseSubmitBody } from "./schema";

export type SubmitEnquiryInput = {
  body: unknown;
  idempotencyKey: string;
  networkSignal: string;
};

export function submitEnquiry(input: SubmitEnquiryInput): EnquiryReceipt {
  const parsed = parseSubmitBody(input.body);
  if (parsed.website && parsed.website.trim().length > 0) {
    throw new EnquiryError("INVALID", "The enquiry could not be accepted.", {
      fields: { form: "The enquiry could not be accepted." },
    });
  }

  const now = Date.now();
  const nowIso = new Date(now).toISOString();
  purgeExpiredAntiSpam(nowIso);
  enforceRateLimit(input.networkSignal, now);

  const digest = sha256Hex(canonicalSubmitDigest(parsed));
  const fingerprint = hmacHex(
    `${parsed.email.toLowerCase()}|${parsed.brief}|${[...parsed.placementIds].sort().join(",")}`,
  );

  const existing = lookupIdempotency(input.idempotencyKey, digest);
  if (existing) {
    return existing;
  }

  const duplicate = lookupFingerprint(fingerprint, nowIso);
  if (duplicate) {
    rememberIdempotency(input.idempotencyKey, digest, duplicate, nowIso);
    return duplicate;
  }

  const enquiryId = randomId("enq");
  const receipt = randomReceipt();
  const purgeAt = new Date(now + PURGE_AFTER_MS).toISOString();

  try {
    withTransaction((database) => {
      database
        .prepare(
          `INSERT INTO enquiries
            (id, receipt, name_enc, email_enc, company_enc, brief_enc, budget_pence, dates_json,
             channels_json, placements_json, state, revision, created_at, updated_at, purge_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'new', 1, ?, ?, ?)`,
        )
        .run(
          enquiryId,
          receipt,
          encryptText(parsed.name),
          encryptText(parsed.email.toLowerCase()),
          encryptText(parsed.company),
          encryptText(parsed.brief),
          parsed.budgetPence ?? null,
          parsed.dates ? JSON.stringify(parsed.dates) : null,
          JSON.stringify(parsed.channels),
          JSON.stringify(parsed.placementIds),
          nowIso,
          nowIso,
          purgeAt,
        );
      database
        .prepare(
          `INSERT INTO enquiry_events
            (id, enquiry_id, from_state, to_state, actor, at, revision)
           VALUES (?, ?, NULL, 'new', 'public', ?, 1)`,
        )
        .run(randomId("evt"), enquiryId, nowIso);
      database
        .prepare(
          `INSERT INTO idempotency (key, request_digest, receipt, enquiry_id, created_at)
           VALUES (?, ?, ?, ?, ?)`,
        )
        .run(input.idempotencyKey, digest, receipt, enquiryId, nowIso);
      database
        .prepare(
          `INSERT INTO fingerprints (digest, receipt, expires_at)
           VALUES (?, ?, ?)`,
        )
        .run(
          fingerprint,
          receipt,
          new Date(now + FINGERPRINT_TTL_MS).toISOString(),
        );
      database
        .prepare(
          `INSERT INTO outbox
            (id, op_key, kind, enquiry_id, admin_path, summary, status, attempts, next_at, last_error, created_at, updated_at)
           VALUES (?, ?, 'enquiry.received', ?, ?, ?, 'pending', 0, ?, NULL, ?, ?)`,
        )
        .run(
          randomId("ntf"),
          `enquiry.received:${enquiryId}`,
          enquiryId,
          `/admin/enquiries/${enquiryId}`,
          "A partnerships enquiry is waiting in the private inbox.",
          nowIso,
          nowIso,
          nowIso,
        );
    });
  } catch (error) {
    const raced = lookupIdempotency(input.idempotencyKey, digest);
    if (raced) {
      return raced;
    }
    if (error instanceof EnquiryError) {
      throw error;
    }
    throw new EnquiryError("UNAVAILABLE", "The enquiry could not be saved.");
  }

  try {
    processNotificationQueue({ limit: 5 });
  } catch {
    // Receipt is already committed. Delivery retries independently.
  }

  return { receipt };
}

function lookupIdempotency(
  key: string,
  digest: string,
): EnquiryReceipt | null {
  const row = getEnquiriesDb()
    .prepare(
      `SELECT request_digest, receipt FROM idempotency WHERE key = ?`,
    )
    .get(key) as { request_digest: string; receipt: string } | undefined;
  if (!row) {
    return null;
  }
  if (row.request_digest !== digest) {
    throw new EnquiryError(
      "CONFLICT",
      "This submission key was already used with different details.",
    );
  }
  return { receipt: row.receipt };
}

function rememberIdempotency(
  key: string,
  digest: string,
  receipt: EnquiryReceipt,
  nowIso: string,
): void {
  const enquiry = getEnquiriesDb()
    .prepare(`SELECT id FROM enquiries WHERE receipt = ?`)
    .get(receipt.receipt) as { id: string } | undefined;
  if (!enquiry) {
    return;
  }
  try {
    getEnquiriesDb()
      .prepare(
        `INSERT INTO idempotency (key, request_digest, receipt, enquiry_id, created_at)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .run(key, digest, receipt.receipt, enquiry.id, nowIso);
  } catch {
    // Concurrent insert of the same key is resolved by the unique constraint.
  }
}

function lookupFingerprint(
  digest: string,
  nowIso: string,
): EnquiryReceipt | null {
  const row = getEnquiriesDb()
    .prepare(
      `SELECT receipt FROM fingerprints WHERE digest = ? AND expires_at > ?`,
    )
    .get(digest, nowIso) as { receipt: string } | undefined;
  return row ? { receipt: row.receipt } : null;
}

function enforceRateLimit(networkSignal: string, now: number): void {
  const bucket = hashNetworkSignal(networkSignal);
  const database = getEnquiriesDb();
  const row = database
    .prepare(`SELECT count, reset_at FROM rate_buckets WHERE bucket = ?`)
    .get(bucket) as { count: number; reset_at: string } | undefined;
  if (!row || Date.parse(row.reset_at) <= now) {
    database
      .prepare(
        `INSERT INTO rate_buckets (bucket, count, reset_at)
         VALUES (?, 1, ?)
         ON CONFLICT(bucket) DO UPDATE SET count = 1, reset_at = excluded.reset_at`,
      )
      .run(bucket, new Date(now + RATE_LIMIT_WINDOW_MS).toISOString());
    return;
  }
  if (row.count >= RATE_LIMIT_MAX) {
    const retryAfterSec = Math.max(
      1,
      Math.ceil((Date.parse(row.reset_at) - now) / 1000),
    );
    throw new EnquiryError("RATE_LIMITED", "Please wait before sending another enquiry.", {
      retryAfterSec,
    });
  }
  database
    .prepare(`UPDATE rate_buckets SET count = count + 1 WHERE bucket = ?`)
    .run(bucket);
}

export function peekEnquiryCountForTests(): number {
  const row = getEnquiriesDb()
    .prepare(`SELECT COUNT(*) AS n FROM enquiries`)
    .get() as { n: number };
  return row.n;
}

export function peekOutboxCountForTests(): number {
  const row = getEnquiriesDb()
    .prepare(`SELECT COUNT(*) AS n FROM outbox`)
    .get() as { n: number };
  return row.n;
}

export type { EnquirySubmitRequest };
