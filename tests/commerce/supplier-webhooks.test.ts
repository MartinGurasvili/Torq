import { afterEach, describe, expect, it } from "vitest";
import { startCheckout } from "@/server/services/commerce/checkout";
import {
  applyLocalOrderAdjustment,
  simulateCheckoutOutcome,
} from "@/server/services/commerce/settlement";
import {
  handleSupplierCallback,
  rejectSupplierHandoff,
  submitSupplierOrder,
} from "@/server/services/commerce/supplier";
import {
  ingestLiveShopifyWebhook,
  ingestLocalFixtureWebhook,
  ingestSupplierWebhook,
} from "@/server/services/commerce/webhooks";
import {
  assertCommerceProviderGate,
  liveCredentialNamesPresent,
} from "@/server/services/commerce/provider-gate";
import { getOwnOrder, listOwnOrders } from "@/server/services/commerce/orders";
import { listOwnRewards } from "@/server/services/commerce/rewards";
import { setCommerceDbForTests } from "@/server/services/commerce/db";
import { setCommercePortsForTests } from "@/server/services/commerce/runtime";
import {
  checkoutSimulateSchema,
  parseOrThrow,
} from "@/server/services/commerce/schemas";
import { createFixtureShop, GUEST_A, sampleRuntime } from "./fixture-shop";

afterEach(() => {
  setCommerceDbForTests(null);
  setCommercePortsForTests(null);
  delete process.env.SHOPIFY_STOREFRONT_PRIVATE_TOKEN;
});

describe("supplier handoff and provider gate", () => {
  it("queues manual supplier links and never submits a live order", () => {
    const shop = createFixtureShop();
    const runtime = sampleRuntime(shop);
    const started = startCheckout(runtime, {
      cookieValue: GUEST_A,
      revision: 3,
      idempotencyKey: "idem-sup-0001",
    });
    const paid = simulateCheckoutOutcome(runtime, {
      cookieValue: GUEST_A,
      checkoutRef: started.checkoutRef,
      outcome: "paid",
    });
    const links = shop.db
      .prepare(`SELECT state FROM supplier_links`)
      .all() as Array<{ state: string }>;
    expect(links).toEqual([{ state: "pending_manual" }]);
    expect(() => submitSupplierOrder()).toThrow(/closed/i);
    expect(() => handleSupplierCallback()).toThrow(/closed/i);
    rejectSupplierHandoff(runtime, {
      orderRef: paid.orderRef ?? "",
      reason: "fixture rejection",
    });
    const order = getOwnOrder(runtime, GUEST_A, paid.orderRef ?? "");
    expect(order.fulfillment).toBe("exception");
  });

  it("records fixture tracking and does not reinstate a spent reward on refund", () => {
    const shop = createFixtureShop();
    const runtime = sampleRuntime(shop);
    const started = startCheckout(runtime, {
      cookieValue: GUEST_A,
      revision: 3,
      idempotencyKey: "idem-track-001",
    });
    simulateCheckoutOutcome(runtime, {
      cookieValue: GUEST_A,
      checkoutRef: started.checkoutRef,
      outcome: "paid",
    });
    ingestLocalFixtureWebhook(runtime, {
      deliveryId: "deliv-track-001",
      topic: "fulfillments/update",
      checkoutRef: started.checkoutRef,
      occurredAt: "2026-12-24T14:05:00.000Z",
    });
    const orders = listOwnOrders(runtime, GUEST_A);
    expect(orders[0]?.tracking[0]).toMatch(/^trk_/);
    ingestLocalFixtureWebhook(runtime, {
      deliveryId: "deliv-refund-001",
      topic: "refunds/create",
      checkoutRef: started.checkoutRef,
      occurredAt: "2026-12-24T14:06:00.000Z",
    });
    expect(listOwnRewards(runtime, GUEST_A)[0]?.status).toBe("spent");
    applyLocalOrderAdjustment(runtime, {
      orderRef: orders[0]?.orderRef ?? "",
      kind: "cancelled",
    });
    expect(listOwnRewards(runtime, GUEST_A)[0]?.status).toBe("spent");
  });

  it("deduplicates local fixture webhooks and ignores live provider routes", () => {
    const shop = createFixtureShop();
    const runtime = sampleRuntime(shop);
    const started = startCheckout(runtime, {
      cookieValue: GUEST_A,
      revision: 3,
      idempotencyKey: "idem-hook-0001",
    });
    const first = ingestLocalFixtureWebhook(runtime, {
      deliveryId: "deliv-paid-0001",
      topic: "orders/paid",
      checkoutRef: started.checkoutRef,
      occurredAt: "2026-12-24T14:01:00.000Z",
    });
    const second = ingestLocalFixtureWebhook(runtime, {
      deliveryId: "deliv-paid-0001",
      topic: "orders/paid",
      checkoutRef: started.checkoutRef,
      occurredAt: "2026-12-24T14:01:00.000Z",
    });
    expect(first.duplicate).toBe(false);
    expect(second.duplicate).toBe(true);
    expect(shop.spendCount()).toBe(1);
    expect(() => ingestLiveShopifyWebhook()).toThrow(/closed/i);
    expect(() => ingestSupplierWebhook()).toThrow(/closed/i);
  });

  it("refuses live commerce credentials", () => {
    process.env.SHOPIFY_STOREFRONT_PRIVATE_TOKEN = "fixture-not-a-real-token";
    expect(liveCredentialNamesPresent()).toContain(
      "SHOPIFY_STOREFRONT_PRIVATE_TOKEN",
    );
    expect(() => assertCommerceProviderGate()).toThrow(/refused/i);
  });

  it("validates simulate payloads with Zod", () => {
    expect(parseOrThrow(checkoutSimulateSchema, { outcome: "paid" })).toEqual({
      outcome: "paid",
    });
    expect(() =>
      parseOrThrow(checkoutSimulateSchema, { outcome: "paid", extra: true }),
    ).toThrow(/invalid/i);
  });
});
