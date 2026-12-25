import { CommerceError } from "./errors";
import { gbp } from "./money";
import type { CommerceRuntime } from "./ports";
import { assertCommerceProviderGate } from "./provider-gate";
import { requireExistingGuest } from "./checkout";

export type AccountOrderSummary = {
  orderRef: string;
  financial: string;
  fulfillment: string;
  total: { amountMinor: number; currency: "GBP" };
  createdAt: string;
  tracking: string[];
};

export type AccountOrderDetail = AccountOrderSummary & {
  subtotal: { amountMinor: number; currency: "GBP" };
  discount: { amountMinor: number; currency: "GBP" };
  rewardApplied: boolean;
  lines: Array<{
    title: string;
    colour: string;
    size: string;
    quantity: number;
    unit: { amountMinor: number; currency: "GBP" };
    line: { amountMinor: number; currency: "GBP" };
  }>;
};

export function listOwnOrders(
  runtime: CommerceRuntime,
  cookieValue: string | undefined,
): AccountOrderSummary[] {
  assertCommerceProviderGate();
  const subject = requireExistingGuest(runtime.ports, cookieValue);
  const rows = runtime.db
    .prepare(
      `SELECT id, order_ref, financial, fulfillment, total_minor, created_at
       FROM orders WHERE subject_id = ? ORDER BY created_at DESC`,
    )
    .all(subject.id) as Array<{
    id: string;
    order_ref: string;
    financial: string;
    fulfillment: string;
    total_minor: number;
    created_at: string;
  }>;

  return rows.map((row) => ({
    orderRef: row.order_ref,
    financial: row.financial,
    fulfillment: row.fulfillment,
    total: gbp(row.total_minor),
    createdAt: row.created_at,
    tracking: trackingFor(runtime, row.id),
  }));
}

export function getOwnOrder(
  runtime: CommerceRuntime,
  cookieValue: string | undefined,
  orderRef: string,
): AccountOrderDetail {
  assertCommerceProviderGate();
  const subject = requireExistingGuest(runtime.ports, cookieValue);
  const row = runtime.db
    .prepare(
      `SELECT id, order_ref, financial, fulfillment, reward_ref,
              subtotal_minor, discount_minor, total_minor, created_at
       FROM orders WHERE order_ref = ?`,
    )
    .get(orderRef) as
    | {
        id: string;
        order_ref: string;
        financial: string;
        fulfillment: string;
        reward_ref: string | null;
        subtotal_minor: number;
        discount_minor: number;
        total_minor: number;
        created_at: string;
      }
    | undefined;
  if (!row) {
    throw new CommerceError("NOT_FOUND", "Order not found.");
  }
  const owner = runtime.db
    .prepare(`SELECT subject_id FROM orders WHERE id = ?`)
    .get(row.id) as { subject_id: string };
  if (owner.subject_id !== subject.id) {
    throw new CommerceError("NOT_FOUND", "Order not found.");
  }

  const lines = runtime.db
    .prepare(
      `SELECT title, colour, size, quantity, unit_minor, line_minor
       FROM order_lines WHERE order_id = ?`,
    )
    .all(row.id) as Array<{
    title: string;
    colour: string;
    size: string;
    quantity: number;
    unit_minor: number;
    line_minor: number;
  }>;

  return {
    orderRef: row.order_ref,
    financial: row.financial,
    fulfillment: row.fulfillment,
    total: gbp(row.total_minor),
    createdAt: row.created_at,
    tracking: trackingFor(runtime, row.id),
    subtotal: gbp(row.subtotal_minor),
    discount: gbp(row.discount_minor),
    rewardApplied: Boolean(row.reward_ref),
    lines: lines.map((line) => ({
      title: line.title,
      colour: line.colour,
      size: line.size,
      quantity: line.quantity,
      unit: gbp(line.unit_minor),
      line: gbp(line.line_minor),
    })),
  };
}

function trackingFor(runtime: CommerceRuntime, orderId: string): string[] {
  const rows = runtime.db
    .prepare(
      `SELECT tracking_ref FROM supplier_links
       WHERE order_id = ? AND tracking_ref IS NOT NULL`,
    )
    .all(orderId) as Array<{ tracking_ref: string }>;
  return rows.map((row) => row.tracking_ref);
}
