import { afterEach, describe, expect, it } from "vitest";
import { CommerceError } from "@/server/services/commerce/errors";
import {
  getCheckoutReview,
  getCheckoutStatus,
  startCheckout,
} from "@/server/services/commerce/checkout";
import { simulateCheckoutOutcome } from "@/server/services/commerce/settlement";
import { listOwnOrders, getOwnOrder } from "@/server/services/commerce/orders";
import { listOwnRewards } from "@/server/services/commerce/rewards";
import { setCommerceDbForTests } from "@/server/services/commerce/db";
import { setCommercePortsForTests } from "@/server/services/commerce/runtime";
import {
  createFixtureShop,
  GUEST_A,
  GUEST_B,
  sampleRuntime,
  SUBJECT_A,
  SUBJECT_B,
  VARIANT_CONFLICT,
  VARIANT_GIFT,
  VARIANT_SALE,
  VARIANT_SOLDOUT,
  VARIANT_TEE,
  VARIANT_UNMAPPED,
} from "./fixture-shop";

afterEach(() => {
  setCommerceDbForTests(null);
  setCommercePortsForTests(null);
});

describe("mock checkout validation", () => {
  it("requires an existing guest and does not create one", () => {
    const shop = createFixtureShop();
    const runtime = sampleRuntime(shop);
    expect(() => getCheckoutReview(runtime, undefined)).toThrow(CommerceError);
    try {
      getCheckoutReview(runtime, undefined);
    } catch (error) {
      expect(error).toMatchObject({ code: "UNAUTHENTICATED", status: 401 });
    }
  });

  it("prices the sample Field tee from the catalogue, not the browser", () => {
    const shop = createFixtureShop();
    const runtime = sampleRuntime(shop);
    const review = getCheckoutReview(runtime, GUEST_A);
    expect(review.bag.subtotal.amountMinor).toBe(4000);
    expect(review.bag.reward?.percent).toBe(15);
    expect(review.bag.total.amountMinor).toBe(3400);
    expect(review.paymentTaken).toBe(false);
  });

  it("rejects an empty bag, stale revision, sold-out line, and unmapped catalogue", () => {
    const shop = createFixtureShop();
    const runtime = sampleRuntime(shop);

    shop.putBag(SUBJECT_A, {
      id: "bag_a",
      revision: 3,
      lines: [],
      rewardEntitlementId: null,
    });
    expect(() =>
      startCheckout(runtime, {
        cookieValue: GUEST_A,
        revision: 3,
        idempotencyKey: "idem-empty-01",
      }),
    ).toThrow(/empty/i);

    shop.putBag(SUBJECT_A, {
      id: "bag_a",
      revision: 4,
      lines: [{ id: "ln_a", variantId: VARIANT_TEE, quantity: 1 }],
      rewardEntitlementId: "ent_15",
    });
    expect(() =>
      startCheckout(runtime, {
        cookieValue: GUEST_A,
        revision: 3,
        idempotencyKey: "idem-stale-01",
      }),
    ).toThrow(/changed/i);

    shop.putBag(SUBJECT_A, {
      id: "bag_a",
      revision: 5,
      lines: [{ id: "ln_s", variantId: VARIANT_SOLDOUT, quantity: 1 }],
      rewardEntitlementId: null,
    });
    expect(() =>
      startCheckout(runtime, {
        cookieValue: GUEST_A,
        revision: 5,
        idempotencyKey: "idem-stock-01",
      }),
    ).toThrow(/available/i);

    shop.putBag(SUBJECT_A, {
      id: "bag_a",
      revision: 6,
      lines: [{ id: "ln_u", variantId: VARIANT_UNMAPPED, quantity: 1 }],
      rewardEntitlementId: null,
    });
    expect(() =>
      startCheckout(runtime, {
        cookieValue: GUEST_A,
        revision: 6,
        idempotencyKey: "idem-unmap-01",
      }),
    ).toThrow(/Unmapped|conflicting/i);

    shop.putBag(SUBJECT_A, {
      id: "bag_a",
      revision: 7,
      lines: [{ id: "ln_c", variantId: VARIANT_CONFLICT, quantity: 1 }],
      rewardEntitlementId: null,
    });
    expect(() =>
      startCheckout(runtime, {
        cookieValue: GUEST_A,
        revision: 7,
        idempotencyKey: "idem-conflict-01",
      }),
    ).toThrow(/Unmapped|conflicting/i);
  });

  it("rejects sale-only or gift-only bags when a reward is applied", () => {
    const shop = createFixtureShop();
    const runtime = sampleRuntime(shop);
    shop.putBag(SUBJECT_A, {
      id: "bag_a",
      revision: 8,
      lines: [{ id: "ln_sale", variantId: VARIANT_SALE, quantity: 1 }],
      rewardEntitlementId: "ent_15",
    });
    expect(() =>
      startCheckout(runtime, {
        cookieValue: GUEST_A,
        revision: 8,
        idempotencyKey: "idem-sale-0001",
      }),
    ).toThrow(/sale or gift/i);

    shop.putBag(SUBJECT_A, {
      id: "bag_a",
      revision: 9,
      lines: [{ id: "ln_gift", variantId: VARIANT_GIFT, quantity: 1 }],
      rewardEntitlementId: "ent_15",
    });
    expect(() =>
      startCheckout(runtime, {
        cookieValue: GUEST_A,
        revision: 9,
        idempotencyKey: "idem-gift-0001",
      }),
    ).toThrow(/sale or gift/i);
  });

  it("starts a local checkout without taking payment and is idempotent", () => {
    const shop = createFixtureShop();
    const runtime = sampleRuntime(shop);
    const first = startCheckout(runtime, {
      cookieValue: GUEST_A,
      revision: 3,
      idempotencyKey: "idem-start-001",
    });
    expect(first.redirectTo.startsWith("/checkout/return?ref=")).toBe(true);
    expect(first.total.amountMinor).toBe(3400);
    const second = startCheckout(runtime, {
      cookieValue: GUEST_A,
      revision: 3,
      idempotencyKey: "idem-start-001",
    });
    expect(second.checkoutRef).toBe(first.checkoutRef);
    expect(() =>
      startCheckout(runtime, {
        cookieValue: GUEST_A,
        revision: 4,
        idempotencyKey: "idem-start-001",
      }),
    ).toThrow(/Idempotency-Key/);
  });

  it("hides another browser’s checkout behind an opaque 404", () => {
    const shop = createFixtureShop();
    const runtime = sampleRuntime(shop);
    const started = startCheckout(runtime, {
      cookieValue: GUEST_A,
      revision: 3,
      idempotencyKey: "idem-owner-001",
    });
    expect(() =>
      getCheckoutStatus(runtime, {
        cookieValue: GUEST_B,
        checkoutRef: started.checkoutRef,
      }),
    ).toThrow(/not found/i);
  });
});

describe("mock settlement and account history", () => {
  it("does not treat a missing server confirmation as paid", () => {
    const shop = createFixtureShop();
    const runtime = sampleRuntime(shop);
    const started = startCheckout(runtime, {
      cookieValue: GUEST_A,
      revision: 3,
      idempotencyKey: "idem-status-001",
    });
    const status = getCheckoutStatus(runtime, {
      cookieValue: GUEST_A,
      checkoutRef: started.checkoutRef,
    });
    expect(status.paid).toBe(false);
    expect(status.paymentTaken).toBe(false);
    expect(listOwnOrders(runtime, GUEST_A)).toEqual([]);
  });

  it("settles once after simulated paid and records local demo history", () => {
    const shop = createFixtureShop();
    const runtime = sampleRuntime(shop);
    const started = startCheckout(runtime, {
      cookieValue: GUEST_A,
      revision: 3,
      idempotencyKey: "idem-paid-0001",
    });
    const paid = simulateCheckoutOutcome(runtime, {
      cookieValue: GUEST_A,
      checkoutRef: started.checkoutRef,
      outcome: "paid",
    });
    expect(paid.status).toBe("paid");
    expect(paid.orderRef).toBeTruthy();
    const again = simulateCheckoutOutcome(runtime, {
      cookieValue: GUEST_A,
      checkoutRef: started.checkoutRef,
      outcome: "paid",
    });
    expect(again.orderRef).toBe(paid.orderRef);
    expect(shop.spendCount()).toBe(1);

    const orders = listOwnOrders(runtime, GUEST_A);
    expect(orders).toHaveLength(1);
    expect(orders[0]?.total.amountMinor).toBe(3400);
    const detail = getOwnOrder(runtime, GUEST_A, paid.orderRef ?? "");
    expect(detail.lines[0]?.title).toBe("Field tee");
    expect(detail.rewardApplied).toBe(true);
    expect(() => getOwnOrder(runtime, GUEST_B, paid.orderRef ?? "")).toThrow(
      /not found/i,
    );

    const rewards = listOwnRewards(runtime, GUEST_A);
    expect(rewards[0]?.status).toBe("spent");
    expect(listOwnRewards(runtime, GUEST_B)).toEqual([]);
    expect(shop.ports.getBagForSubject(SUBJECT_A).lines).toEqual([]);
    expect(shop.ports.getBagForSubject(SUBJECT_B).lines).toHaveLength(1);
  });

  it("preserves the bag on cancel and does not spend the reward", () => {
    const shop = createFixtureShop();
    const runtime = sampleRuntime(shop);
    const started = startCheckout(runtime, {
      cookieValue: GUEST_A,
      revision: 3,
      idempotencyKey: "idem-cancel-01",
    });
    const cancelled = simulateCheckoutOutcome(runtime, {
      cookieValue: GUEST_A,
      checkoutRef: started.checkoutRef,
      outcome: "cancelled",
    });
    expect(cancelled.status).toBe("cancelled");
    expect(shop.spendCount()).toBe(0);
    expect(getCheckoutReview(runtime, GUEST_A).bag.lines).toHaveLength(1);
    expect(listOwnRewards(runtime, GUEST_A)[0]?.status).toBe("available");
  });

  it("keeps delayed payment pending and fails closed without settlement methods", () => {
    const shop = createFixtureShop();
    const runtime = sampleRuntime(shop);
    const started = startCheckout(runtime, {
      cookieValue: GUEST_A,
      revision: 3,
      idempotencyKey: "idem-delay-001",
    });
    const delayed = simulateCheckoutOutcome(runtime, {
      cookieValue: GUEST_A,
      checkoutRef: started.checkoutRef,
      outcome: "delayed",
    });
    expect(delayed.status).toBe("delayed");
    expect(getCheckoutStatus(runtime, {
      cookieValue: GUEST_A,
      checkoutRef: started.checkoutRef,
    }).paid).toBe(false);

    const closed = createFixtureShop({ settlementAvailable: false });
    const closedRuntime = sampleRuntime(closed);
    expect(() =>
      startCheckout(closedRuntime, {
        cookieValue: GUEST_A,
        revision: 3,
        idempotencyKey: "idem-closed-01",
      }),
    ).toThrow(/unavailable/i);
  });

  it("rejects an expired reward at checkout start", () => {
    const shop = createFixtureShop();
    shop.setNow(new Date("2026-12-27T14:00:00.000Z"));
    const runtime = sampleRuntime(shop);
    expect(() =>
      startCheckout(runtime, {
        cookieValue: GUEST_A,
        revision: 3,
        idempotencyKey: "idem-exp-0001",
      }),
    ).toThrow(/expired/i);
  });
});
