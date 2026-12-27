import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resetLocalDbForTests, getLocalDb } from "@/server/adapters/local/db";
import { addBagLine, getBagForSubject } from "@/server/services/bag";
import { getVariantBySku } from "@/server/services/catalogue";
import { getOrCreateSubjectFromGuestCookie } from "@/server/services/subject";
import {
  applyEntitlementToBag,
  getBestReward,
  issueClaim,
} from "@/server/rewards/entitlements";
import {
  getCheckoutReview,
  getCheckoutStatus,
  startCheckout,
} from "@/server/services/commerce/checkout";
import { simulateCheckoutOutcome } from "@/server/services/commerce/settlement";
import { listOwnOrders, getOwnOrder } from "@/server/services/commerce/orders";
import { listOwnRewards } from "@/server/services/commerce/rewards";
import { resetCommerceDbCacheForTests } from "@/server/services/commerce/db";
import {
  getCommerceRuntime,
  primeCommerceRuntime,
  resetCommerceRuntimeForTests,
} from "@/server/services/commerce/runtime";

const previousSqlite = process.env.TORQ_SQLITE_PATH;
const previousMode = process.env.APP_MODE;

function insertRun(subjectId: string, runId: string): void {
  getLocalDb()
    .prepare(
      `INSERT INTO runs (
        id, subject_id, seed, sim_version, campaign_version, nonce_digest, mode,
        state, verified_tick, high_water_mm, crashed, last_steer, last_brake,
        lease_expires_at, created_at, finished_at
      ) VALUES (?, ?, 1, 'torq-sim-1', 'campaign-1', 'nonce', 'drive',
        'verified', 1, 3000000, 1, 0, 0, ?, ?, ?)`,
    )
    .run(
      runId,
      subjectId,
      "2026-12-25T00:00:00.000Z",
      "2026-12-24T14:00:00.000Z",
      "2026-12-24T14:10:00.000Z",
    );
}

beforeEach(() => {
  process.env.APP_MODE = "test";
  process.env.TORQ_SQLITE_PATH = join(
    mkdtempSync(join(tmpdir(), "torq-commerce-")),
    "torq.sqlite",
  );
  resetLocalDbForTests();
  resetCommerceDbCacheForTests();
  resetCommerceRuntimeForTests();
});

afterEach(() => {
  resetLocalDbForTests();
  resetCommerceDbCacheForTests();
  resetCommerceRuntimeForTests();
  if (previousSqlite === undefined) {
    delete process.env.TORQ_SQLITE_PATH;
  } else {
    process.env.TORQ_SQLITE_PATH = previousSqlite;
  }
  if (previousMode === undefined) {
    delete process.env.APP_MODE;
  } else {
    process.env.APP_MODE = previousMode;
  }
});

describe("shop integration handshake", () => {
  it("checks out the sample Field tee against the real local bag and ledger", async () => {
    const guest = getOrCreateSubjectFromGuestCookie(undefined);
    const other = getOrCreateSubjectFromGuestCookie(undefined);
    const variant = getVariantBySku("TORQ-FT-SAGE-M");
    expect(variant?.priceMinor).toBe(4000);
    expect(variant?.mapping.state).toBe("mapped");

    const added = addBagLine({
      subjectId: guest.subject.id,
      variantId: variant!.variantId,
      quantity: 1,
    });
    expect(added.ok).toBe(true);

    insertRun(guest.subject.id, "run_commerce_15");
    const claim = issueClaim({
      subjectId: guest.subject.id,
      runId: "run_commerce_15",
      percent: 15,
      distanceMm: 3_000_000,
      expiresAt: new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString(),
    });
    const bagAfterAdd = getBagForSubject(guest.subject.id);
    const applied = applyEntitlementToBag({
      subjectId: guest.subject.id,
      entitlementId: claim.entitlementId,
      revision: bagAfterAdd.revision,
    });
    expect(applied.ok).toBe(true);

    await primeCommerceRuntime();
    const runtime = getCommerceRuntime();
    const review = getCheckoutReview(runtime, guest.cookieValue);
    expect(review.bag.subtotal.amountMinor).toBe(4000);
    expect(review.bag.total.amountMinor).toBe(3400);

    const started = startCheckout(runtime, {
      cookieValue: guest.cookieValue,
      revision: review.bag.revision,
      idempotencyKey: "idem-int-start-01",
    });
    expect(started.total.amountMinor).toBe(3400);
    expect(
      getCheckoutStatus(runtime, {
        cookieValue: guest.cookieValue,
        checkoutRef: started.checkoutRef,
      }).paid,
    ).toBe(false);
    expect(getBestReward(guest.subject.id)?.status).toBe("reserved");

    const paid = simulateCheckoutOutcome(runtime, {
      cookieValue: guest.cookieValue,
      checkoutRef: started.checkoutRef,
      outcome: "paid",
    });
    expect(paid.status).toBe("paid");
    expect(paid.orderRef).toBeTruthy();
    expect(getBestReward(guest.subject.id)).toBeNull();
    expect(listOwnRewards(runtime, guest.cookieValue)[0]?.status).toBe("spent");

    const orders = listOwnOrders(runtime, guest.cookieValue);
    expect(orders).toHaveLength(1);
    expect(orders[0]?.total.amountMinor).toBe(3400);
    const detail = getOwnOrder(runtime, guest.cookieValue, paid.orderRef ?? "");
    expect(detail.lines[0]?.title).toBe("Field tee");
    expect(() =>
      getOwnOrder(runtime, other.cookieValue, paid.orderRef ?? ""),
    ).toThrow(/not found/i);

    const links = getLocalDb()
      .prepare(`SELECT state FROM supplier_links`)
      .all() as Array<{ state: string }>;
    expect(links).toEqual([{ state: "pending_manual" }]);

    const ledger = getLocalDb()
      .prepare(`SELECT reason FROM ledger WHERE entitlement_id = ? ORDER BY created_at`)
      .all(claim.entitlementId) as Array<{ reason: string }>;
    expect(ledger.map((row) => row.reason)).toEqual(["claim", "reserve", "spend"]);
    expect(getBagForSubject(guest.subject.id).lines).toEqual([]);
    expect(getBagForSubject(other.subject.id).lines).toEqual([]);
  });

  it("requires an existing guest cookie and ignores a missing subject", async () => {
    await primeCommerceRuntime();
    const runtime = getCommerceRuntime();
    expect(() => getCheckoutReview(runtime, undefined)).toThrow(/shop or bag/i);
  });

  it("clears only purchased lines after server-confirmed mock payment", async () => {
    const guest = getOrCreateSubjectFromGuestCookie(undefined);
    const tee = getVariantBySku("TORQ-FT-SAGE-M");
    const extra = getVariantBySku("TORQ-FT-SAGE-L") ?? getVariantBySku("TORQ-FT-IVORY-M");
    expect(tee).toBeTruthy();
    expect(extra).toBeTruthy();

    expect(
      addBagLine({
        subjectId: guest.subject.id,
        variantId: tee!.variantId,
        quantity: 1,
      }).ok,
    ).toBe(true);

    await primeCommerceRuntime();
    const runtime = getCommerceRuntime();
    const review = getCheckoutReview(runtime, guest.cookieValue);
    const started = startCheckout(runtime, {
      cookieValue: guest.cookieValue,
      revision: review.bag.revision,
      idempotencyKey: "idem-int-partial-01",
    });

    expect(
      addBagLine({
        subjectId: guest.subject.id,
        variantId: extra!.variantId,
        quantity: 1,
      }).ok,
    ).toBe(true);

    const delayed = simulateCheckoutOutcome(runtime, {
      cookieValue: guest.cookieValue,
      checkoutRef: started.checkoutRef,
      outcome: "delayed",
    });
    expect(delayed.status).toBe("delayed");
    expect(getBagForSubject(guest.subject.id).lines).toHaveLength(2);

    const paid = simulateCheckoutOutcome(runtime, {
      cookieValue: guest.cookieValue,
      checkoutRef: started.checkoutRef,
      outcome: "paid",
    });
    expect(paid.status).toBe("paid");
    const remaining = getBagForSubject(guest.subject.id).lines;
    expect(remaining).toHaveLength(1);
    expect(remaining[0]?.variantId).toBe(extra!.variantId);
  });

  it("keeps the bag when mock checkout is cancelled", async () => {
    const guest = getOrCreateSubjectFromGuestCookie(undefined);
    const tee = getVariantBySku("TORQ-FT-SAGE-M");
    expect(
      addBagLine({
        subjectId: guest.subject.id,
        variantId: tee!.variantId,
        quantity: 1,
      }).ok,
    ).toBe(true);

    await primeCommerceRuntime();
    const runtime = getCommerceRuntime();
    const review = getCheckoutReview(runtime, guest.cookieValue);
    const started = startCheckout(runtime, {
      cookieValue: guest.cookieValue,
      revision: review.bag.revision,
      idempotencyKey: "idem-int-cancel-01",
    });
    const cancelled = simulateCheckoutOutcome(runtime, {
      cookieValue: guest.cookieValue,
      checkoutRef: started.checkoutRef,
      outcome: "cancelled",
    });
    expect(cancelled.status).toBe("cancelled");
    expect(getBagForSubject(guest.subject.id).lines).toHaveLength(1);
  });
});
