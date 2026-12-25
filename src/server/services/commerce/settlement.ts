import type { DatabaseSync } from "node:sqlite";
import { CommerceError } from "./errors";
import { nowIso, opaqueId } from "./ids";
import type { CommerceRuntime } from "./ports";
import { assertMockSimulationAllowed } from "./provider-gate";
import {
  parseSnapshot,
  readSession,
  requireExistingGuest,
  type CheckoutSessionStatus,
  type SessionRow,
} from "./checkout";
import { queueSupplierHandoff } from "./supplier";

export type SimulateOutcome =
  | "paid"
  | "cancelled"
  | "timeout"
  | "delayed"
  | "abandoned";

export function simulateCheckoutOutcome(
  runtime: CommerceRuntime,
  args: {
    cookieValue: string | undefined;
    checkoutRef: string;
    outcome: SimulateOutcome;
  },
): { checkoutRef: string; status: CheckoutSessionStatus; orderRef: string | null } {
  assertMockSimulationAllowed();
  const subject = requireExistingGuest(runtime.ports, args.cookieValue);

  return runtime.withTransaction((db) => {
    const row = readSession(db, args.checkoutRef);
    if (!row || row.subject_id !== subject.id) {
      throw new CommerceError("NOT_FOUND", "Checkout not found.");
    }

    if (args.outcome === "paid") {
      return completeMockPaid(runtime, db, row);
    }
    if (args.outcome === "delayed") {
      return markDelayed(db, row, runtime.now());
    }
    return releaseWithoutSpend(runtime, db, row, args.outcome, runtime.now());
  });
}

export function completeMockPaid(
  runtime: CommerceRuntime,
  db: DatabaseSync,
  row: SessionRow,
): { checkoutRef: string; status: CheckoutSessionStatus; orderRef: string | null } {
  if (row.status === "paid") {
    const existing = db
      .prepare(`SELECT order_ref FROM orders WHERE checkout_ref = ?`)
      .get(row.ref) as { order_ref: string } | undefined;
    return {
      checkoutRef: row.ref,
      status: "paid",
      orderRef: existing?.order_ref ?? null,
    };
  }
  if (
    row.status === "cancelled" ||
    row.status === "expired" ||
    row.status === "abandoned"
  ) {
    throw new CommerceError(
      "CONFLICT",
      "This checkout can no longer be completed.",
    );
  }

  if (row.entitlement_id) {
    if (!runtime.ports.spendEntitlementOnce || !row.reservation_id) {
      throw new CommerceError(
        "SETTLEMENT_UNAVAILABLE",
        "Reward settlement is unavailable. The entitlement was not spent.",
      );
    }
  }

  const created = nowIso(runtime.now());
  const orderId = opaqueId("ord");
  const orderRef = opaqueId("loc");
  const snapshot = parseSnapshot(row);

  db.prepare(
    `INSERT INTO orders (
      id, store, order_ref, subject_id, checkout_ref, financial, fulfillment,
      reward_ref, currency, subtotal_minor, discount_minor, total_minor,
      created_at, updated_at
    ) VALUES (?, 'local', ?, ?, ?, 'paid', 'pending_manual', ?, 'GBP', ?, ?, ?, ?, ?)`,
  ).run(
    orderId,
    orderRef,
    row.subject_id,
    row.ref,
    row.entitlement_id,
    row.subtotal_minor,
    row.discount_minor,
    row.total_minor,
    created,
    created,
  );

  for (const line of snapshot.lines) {
    if (line.mappingState !== "mapped") {
      throw new CommerceError(
        "UNMAPPED",
        "Unmapped or conflicting catalogue lines block supplier handoff.",
      );
    }
    const lineId = opaqueId("oln");
    db.prepare(
      `INSERT INTO order_lines (
        id, order_id, variant_id, sku, title, colour, size, quantity,
        unit_minor, line_minor, sale, gift, mapping_state
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      lineId,
      orderId,
      line.variantId,
      line.sku,
      line.title,
      line.colour,
      line.size,
      line.quantity,
      line.unitMinor,
      line.lineMinor,
      line.sale ? 1 : 0,
      line.gift ? 1 : 0,
      line.mappingState,
    );
    queueSupplierHandoff(db, {
      orderId,
      orderLineId: lineId,
      now: created,
    });
  }

  if (row.entitlement_id && row.reservation_id && runtime.ports.spendEntitlementOnce) {
    const spent = runtime.ports.spendEntitlementOnce({
      db,
      subjectId: row.subject_id,
      entitlementId: row.entitlement_id,
      reservationId: row.reservation_id,
      checkoutRef: row.ref,
      orderRef,
      idempotencyKey: `spend:${row.ref}`,
    });
    if (!spent.ok) {
      throw new CommerceError(
        "CONFLICT",
        "The reward could not be spent for this checkout.",
      );
    }
  }

  if (!runtime.ports.removePurchasedBagLines) {
    throw new CommerceError(
      "SETTLEMENT_UNAVAILABLE",
      "Purchased bag lines could not be cleared after mock payment.",
    );
  }
  const cleared = runtime.ports.removePurchasedBagLines({
    db,
    subjectId: row.subject_id,
    bagId: row.bag_id,
    lines: snapshot.lines.map((line) => ({
      variantId: line.variantId,
      quantity: line.quantity,
    })),
    entitlementId: row.entitlement_id,
  });
  if (!cleared.ok) {
    throw new CommerceError(
      "CONFLICT",
      "Purchased bag lines could not be cleared after mock payment.",
    );
  }

  db.prepare(
    `UPDATE checkout_sessions
     SET status = 'paid', paid_at = ?, updated_at = ?
     WHERE ref = ?`,
  ).run(created, created, row.ref);

  return { checkoutRef: row.ref, status: "paid", orderRef };
}

function markDelayed(
  db: DatabaseSync,
  row: SessionRow,
  now: Date,
): { checkoutRef: string; status: CheckoutSessionStatus; orderRef: string | null } {
  if (row.status === "paid") {
    throw new CommerceError("CONFLICT", "This checkout is already complete.");
  }
  if (
    row.status === "cancelled" ||
    row.status === "expired" ||
    row.status === "abandoned"
  ) {
    throw new CommerceError("CONFLICT", "This checkout is closed.");
  }
  const stamp = nowIso(now);
  db.prepare(
    `UPDATE checkout_sessions SET status = 'delayed', updated_at = ? WHERE ref = ?`,
  ).run(stamp, row.ref);
  return { checkoutRef: row.ref, status: "delayed", orderRef: null };
}

function releaseWithoutSpend(
  runtime: CommerceRuntime,
  db: DatabaseSync,
  row: SessionRow,
  outcome: "cancelled" | "timeout" | "abandoned",
  now: Date,
): { checkoutRef: string; status: CheckoutSessionStatus; orderRef: string | null } {
  const nextStatus: CheckoutSessionStatus =
    outcome === "timeout" ? "expired" : outcome;
  if (row.status === "paid") {
    throw new CommerceError(
      "CONFLICT",
      "A completed mock checkout cannot be cancelled here.",
    );
  }
  if (row.status === nextStatus) {
    return { checkoutRef: row.ref, status: nextStatus, orderRef: null };
  }
  if (
    row.status === "cancelled" ||
    row.status === "expired" ||
    row.status === "abandoned"
  ) {
    return { checkoutRef: row.ref, status: row.status, orderRef: null };
  }

  if (row.reservation_id) {
    if (!runtime.ports.releaseReservation) {
      throw new CommerceError(
        "SETTLEMENT_UNAVAILABLE",
        "Reward reservation release is unavailable.",
      );
    }
    const released = runtime.ports.releaseReservation({
      db,
      subjectId: row.subject_id,
      reservationId: row.reservation_id,
      checkoutRef: row.ref,
      reason:
        outcome === "timeout"
          ? "expired"
          : outcome === "abandoned"
            ? "abandoned"
            : "cancelled",
    });
    if (!released.ok && released.code !== "NOT_FOUND") {
      throw new CommerceError(
        "CONFLICT",
        "The reward reservation could not be released.",
      );
    }
  }

  const stamp = nowIso(now);
  db.prepare(
    `UPDATE checkout_sessions
     SET status = ?, cancelled_at = ?, updated_at = ?
     WHERE ref = ?`,
  ).run(nextStatus, stamp, stamp, row.ref);

  return { checkoutRef: row.ref, status: nextStatus, orderRef: null };
}

export function applyLocalOrderAdjustment(
  runtime: CommerceRuntime,
  args: {
    orderRef: string;
    kind: "cancelled" | "refunded";
  },
): void {
  runtime.withTransaction((db) => {
    applyLocalOrderAdjustmentInDb(db, runtime.now(), args);
  });
}

export function applyLocalOrderAdjustmentInDb(
  db: DatabaseSync,
  now: Date,
  args: {
    orderRef: string;
    kind: "cancelled" | "refunded";
  },
): void {
  const order = db
    .prepare(`SELECT id, financial FROM orders WHERE order_ref = ?`)
    .get(args.orderRef) as { id: string; financial: string } | undefined;
  if (!order) {
    throw new CommerceError("NOT_FOUND", "Order not found.");
  }
  const stamp = nowIso(now);
  db.prepare(
    `UPDATE orders SET financial = ?, fulfillment = CASE
       WHEN ? = 'cancelled' THEN 'cancelled' ELSE fulfillment END,
       updated_at = ? WHERE id = ?`,
  ).run(args.kind, args.kind, stamp, order.id);
  if (args.kind === "cancelled") {
    db.prepare(
      `UPDATE supplier_links SET state = 'cancelled', updated_at = ?
       WHERE order_id = ? AND state != 'rejected'`,
    ).run(stamp, order.id);
  }
}
