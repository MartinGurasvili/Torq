import type { DatabaseSync } from "node:sqlite";
import { CommerceError } from "./errors";
import { nowIso, opaqueId } from "./ids";
import type { CommerceRuntime } from "./ports";
import { rejectSupplierCallback } from "./provider-gate";

export type SupplierLinkState =
  | "pending_manual"
  | "rejected"
  | "submitted_fixture"
  | "in_production_fixture"
  | "shipped_fixture"
  | "delivered_fixture"
  | "cancelled";

export function queueSupplierHandoff(
  db: DatabaseSync,
  args: { orderId: string; orderLineId: string; now: string },
): void {
  db.prepare(
    `INSERT INTO supplier_links (
      id, order_id, order_line_id, supplier_order, supplier_line, state,
      tracking_ref, created_at, updated_at
    ) VALUES (?, ?, ?, NULL, NULL, 'pending_manual', NULL, ?, ?)`,
  ).run(opaqueId("sup"), args.orderId, args.orderLineId, args.now, args.now);
}

export function rejectSupplierHandoff(
  runtime: CommerceRuntime,
  args: { orderRef: string; reason: string },
): void {
  void args.reason;
  runtime.withTransaction((db) => {
    rejectSupplierHandoffInDb(db, runtime.now(), args.orderRef);
  });
}

export function rejectSupplierHandoffInDb(
  db: DatabaseSync,
  now: Date,
  orderRef: string,
): void {
  const order = requireOrder(db, orderRef);
  const stamp = nowIso(now);
  db.prepare(
    `UPDATE supplier_links SET state = 'rejected', updated_at = ? WHERE order_id = ?`,
  ).run(stamp, order.id);
  db.prepare(
    `UPDATE orders SET fulfillment = 'exception', updated_at = ? WHERE id = ?`,
  ).run(stamp, order.id);
}

export function recordFixtureTracking(
  runtime: CommerceRuntime,
  args: { orderRef: string; trackingRef: string },
): void {
  runtime.withTransaction((db) => {
    recordFixtureTrackingInDb(db, runtime.now(), args);
  });
}

export function recordFixtureTrackingInDb(
  db: DatabaseSync,
  now: Date,
  args: { orderRef: string; trackingRef: string },
): void {
  const order = requireOrder(db, args.orderRef);
  const stamp = nowIso(now);
  db.prepare(
    `UPDATE supplier_links
     SET state = 'shipped_fixture', tracking_ref = ?, updated_at = ?
     WHERE order_id = ?`,
  ).run(args.trackingRef, stamp, order.id);
  db.prepare(
    `UPDATE orders SET fulfillment = 'shipped', updated_at = ? WHERE id = ?`,
  ).run(stamp, order.id);
}

export function submitSupplierOrder(): never {
  throw new CommerceError(
    "PROVIDER_GATED",
    "Supplier submission stays closed. Paying a supplier can start production.",
  );
}

export function handleSupplierCallback(): never {
  rejectSupplierCallback();
}

function requireOrder(
  db: DatabaseSync,
  orderRef: string,
): { id: string } {
  const order = db
    .prepare(`SELECT id FROM orders WHERE order_ref = ?`)
    .get(orderRef) as { id: string } | undefined;
  if (!order) {
    throw new CommerceError("NOT_FOUND", "Order not found.");
  }
  return order;
}
