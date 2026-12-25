import type {
  EnqueueNotificationInput,
  EnqueueNotificationResult,
  ProcessNotificationQueueOptions,
  ProcessNotificationQueueResult,
} from "@/contracts/audience";
import { NOTIFY_MAX_ATTEMPTS } from "./config";
import { getEnquiriesDb, withTransaction } from "./db";
import { randomId } from "./crypto";
import { EnquiryError } from "./errors";

export type LocalDeliveryAdapter = {
  deliver(input: {
    deliveryId: string;
    adminPath: string;
    summary: string;
  }): void;
};

const defaultAdapter: LocalDeliveryAdapter = {
  deliver(input) {
    const database = getEnquiriesDb();
    database
      .prepare(
        `INSERT OR IGNORE INTO local_inbox
          (delivery_id, outbox_id, admin_path, summary, created_at)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .run(
        input.deliveryId,
        input.deliveryId,
        input.adminPath,
        input.summary,
        new Date().toISOString(),
      );
  },
};

let adapter: LocalDeliveryAdapter = defaultAdapter;

export function setLocalDeliveryAdapterForTests(
  next: LocalDeliveryAdapter | null,
): void {
  adapter = next ?? defaultAdapter;
}

export function enqueueNotification(
  input: EnqueueNotificationInput,
): EnqueueNotificationResult {
  if (input.kind !== "enquiry.received") {
    throw new EnquiryError("INVALID", "Unsupported notification kind.");
  }
  if (
    !input.adminPath.startsWith("/admin/") ||
    /[\r\n]/.test(input.adminPath) ||
    /[\r\n]/.test(input.summary)
  ) {
    throw new EnquiryError("INVALID", "Notification payload is invalid.");
  }
  const database = getEnquiriesDb();
  const existing = database
    .prepare(`SELECT id FROM outbox WHERE op_key = ?`)
    .get(input.idempotencyKey) as { id: string } | undefined;
  if (existing) {
    return { id: existing.id };
  }
  const id = randomId("ntf");
  const now = new Date().toISOString();
  database
    .prepare(
      `INSERT INTO outbox
        (id, op_key, kind, enquiry_id, admin_path, summary, status, attempts, next_at, last_error, created_at, updated_at)
       VALUES (?, ?, ?, NULL, ?, ?, 'pending', 0, ?, NULL, ?, ?)`,
    )
    .run(
      id,
      input.idempotencyKey,
      input.kind,
      input.adminPath,
      input.summary,
      now,
      now,
      now,
    );
  return { id };
}

export function enqueueEnquiryNotice(input: {
  enquiryId: string;
  receipt: string;
}): EnqueueNotificationResult {
  return enqueueNotification({
    kind: "enquiry.received",
    idempotencyKey: `enquiry.received:${input.enquiryId}`,
    adminPath: `/admin/enquiries/${input.enquiryId}`,
    summary: "A partnerships enquiry is waiting in the private inbox.",
  });
}

export function processNotificationQueue(
  options?: ProcessNotificationQueueOptions,
): ProcessNotificationQueueResult {
  const limit = Math.min(Math.max(options?.limit ?? 10, 1), 50);
  const now = new Date().toISOString();
  const database = getEnquiriesDb();
  const rows = database
    .prepare(
      `SELECT id, admin_path, summary, attempts
       FROM outbox
       WHERE status IN ('pending', 'retry') AND next_at <= ?
       ORDER BY next_at ASC
       LIMIT ?`,
    )
    .all(now, limit) as Array<{
    id: string;
    admin_path: string;
    summary: string;
    attempts: number;
  }>;

  const result: ProcessNotificationQueueResult = {
    processed: 0,
    delivered: 0,
    retried: 0,
    deadLettered: 0,
  };

  for (const row of rows) {
    result.processed += 1;
    const attempt = row.attempts + 1;
    try {
      adapter.deliver({
        deliveryId: row.id,
        adminPath: row.admin_path,
        summary: row.summary,
      });
      withTransaction((tx) => {
        tx.prepare(
          `UPDATE outbox
           SET status = 'delivered', attempts = ?, updated_at = ?, last_error = NULL
           WHERE id = ?`,
        ).run(attempt, new Date().toISOString(), row.id);
        tx.prepare(
          `INSERT INTO notification_attempts (id, outbox_id, attempt, status, at, detail)
           VALUES (?, ?, ?, 'delivered', ?, NULL)`,
        ).run(randomId("nta"), row.id, attempt, new Date().toISOString());
      });
      result.delivered += 1;
    } catch (error) {
      const detail =
        error instanceof Error ? error.message.slice(0, 180) : "delivery failed";
      const dead = attempt >= NOTIFY_MAX_ATTEMPTS;
      const delayMs = Math.min(60_000, 500 * 2 ** (attempt - 1));
      const nextAt = new Date(Date.now() + delayMs).toISOString();
      withTransaction((tx) => {
        tx.prepare(
          `UPDATE outbox
           SET status = ?, attempts = ?, next_at = ?, last_error = ?, updated_at = ?
           WHERE id = ?`,
        ).run(
          dead ? "dead" : "retry",
          attempt,
          nextAt,
          detail,
          new Date().toISOString(),
          row.id,
        );
        tx.prepare(
          `INSERT INTO notification_attempts (id, outbox_id, attempt, status, at, detail)
           VALUES (?, ?, ?, ?, ?, ?)`,
        ).run(
          randomId("nta"),
          row.id,
          attempt,
          dead ? "dead" : "retry",
          new Date().toISOString(),
          detail,
        );
      });
      if (dead) {
        result.deadLettered += 1;
      } else {
        result.retried += 1;
      }
    }
  }

  return result;
}

export function listLocalInboxForTests(): Array<{
  deliveryId: string;
  adminPath: string;
  summary: string;
}> {
  return (
    getEnquiriesDb()
      .prepare(
        `SELECT delivery_id AS deliveryId, admin_path AS adminPath, summary
         FROM local_inbox ORDER BY created_at ASC`,
      )
      .all() as Array<{
      deliveryId: string;
      adminPath: string;
      summary: string;
    }>
  );
}

export function forceOutboxDueForTests(id: string): void {
  getEnquiriesDb()
    .prepare(`UPDATE outbox SET next_at = ? WHERE id = ?`)
    .run(new Date(0).toISOString(), id);
}
