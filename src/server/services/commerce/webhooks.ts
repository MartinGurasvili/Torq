import { createHash } from "node:crypto";
import { CommerceError } from "./errors";
import { nowIso } from "./ids";
import type { CommerceRuntime } from "./ports";
import {
  isLocalCommerceMode,
  rejectLiveShopifyWebhook,
  rejectSupplierCallback,
} from "./provider-gate";
import {
  completeMockPaid,
  applyLocalOrderAdjustmentInDb,
} from "./settlement";
import { readSession } from "./checkout";
import { recordFixtureTrackingInDb } from "./supplier";

export type LocalWebhookEvent = {
  deliveryId: string;
  topic:
    | "orders/paid"
    | "orders/cancelled"
    | "refunds/create"
    | "fulfillments/update";
  checkoutRef: string;
  occurredAt: string;
};

export function ingestLiveShopifyWebhook(): never {
  rejectLiveShopifyWebhook();
}

export function ingestSupplierWebhook(): never {
  rejectSupplierCallback();
}

export function ingestLocalFixtureWebhook(
  runtime: CommerceRuntime,
  event: LocalWebhookEvent,
): { duplicate: boolean; status: string } {
  if (!isLocalCommerceMode()) {
    throw new CommerceError(
      "PROVIDER_GATED",
      "Fixture webhooks are closed outside local mode.",
    );
  }

  return runtime.withTransaction((db) => {
    const digest = createHash("sha256")
      .update(JSON.stringify(event))
      .digest("hex");
    const existing = db
      .prepare(
        `SELECT status FROM webhook_inbox WHERE provider = 'local-fixture' AND delivery_id = ?`,
      )
      .get(event.deliveryId) as { status: string } | undefined;
    if (existing) {
      return { duplicate: true, status: existing.status };
    }

    const received = nowIso(runtime.now());
    db.prepare(
      `INSERT INTO webhook_inbox (
        provider, delivery_id, topic, payload_digest, status, received_at, processed_at
      ) VALUES ('local-fixture', ?, ?, ?, 'received', ?, NULL)`,
    ).run(event.deliveryId, event.topic, digest, received);

    const session = readSession(db, event.checkoutRef);
    if (!session) {
      db.prepare(
        `UPDATE webhook_inbox SET status = 'ignored', processed_at = ?
         WHERE provider = 'local-fixture' AND delivery_id = ?`,
      ).run(received, event.deliveryId);
      return { duplicate: false, status: "ignored" };
    }

    if (event.topic === "orders/paid") {
      if (session.status !== "paid") {
        completeMockPaid(runtime, db, session);
      }
    } else if (event.topic === "orders/cancelled") {
      const order = db
        .prepare(`SELECT order_ref FROM orders WHERE checkout_ref = ?`)
        .get(session.ref) as { order_ref: string } | undefined;
      if (order) {
        applyLocalOrderAdjustmentInDb(db, runtime.now(), {
          orderRef: order.order_ref,
          kind: "cancelled",
        });
      }
    } else if (event.topic === "refunds/create") {
      const order = db
        .prepare(`SELECT order_ref FROM orders WHERE checkout_ref = ?`)
        .get(session.ref) as { order_ref: string } | undefined;
      if (order) {
        applyLocalOrderAdjustmentInDb(db, runtime.now(), {
          orderRef: order.order_ref,
          kind: "refunded",
        });
      }
    } else if (event.topic === "fulfillments/update") {
      const order = db
        .prepare(`SELECT order_ref, financial FROM orders WHERE checkout_ref = ?`)
        .get(session.ref) as { order_ref: string; financial: string } | undefined;
      if (order && order.financial === "paid") {
        recordFixtureTrackingInDb(db, runtime.now(), {
          orderRef: order.order_ref,
          trackingRef: `trk_${event.deliveryId.slice(0, 12)}`,
        });
      }
    }

    db.prepare(
      `UPDATE webhook_inbox SET status = 'processed', processed_at = ?
       WHERE provider = 'local-fixture' AND delivery_id = ?`,
    ).run(nowIso(runtime.now()), event.deliveryId);
    return { duplicate: false, status: "processed" };
  });
}
