import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resetLocalDbForTests } from "@/server/adapters/local/db";
import { addBagLine, getBagForSubject } from "@/server/services/bag";
import { getVariantBySku, listPublishedVariants } from "@/server/services/catalogue";
import { getOrCreateSubjectFromGuestCookie, lookupSubjectByGuestCookie } from "@/server/services/subject";
import {
  applyEntitlementToBag,
  getBestReward,
  recordMockRedemption,
  reserveEntitlement,
  spendEntitlementOnce,
} from "@/server/rewards/entitlements";
import { getLocalDb, withLocalTransaction } from "@/server/adapters/local/db";
import { issueClaim } from "@/server/rewards/entitlements";
import { addHoursIso } from "@/server/ids";
import { getLocalDb as openDb } from "@/server/adapters/local/db";

function insertRun(subjectId: string, runId: string) {
  openDb()
    .prepare(
      `INSERT INTO runs (
        id, subject_id, seed, sim_version, campaign_version, nonce_digest, mode, state,
        verified_tick, high_water_mm, crashed, crash_tick, last_steer, last_brake,
        sim_state_json, lease_expires_at, created_at, finished_at
      ) VALUES (?, ?, 1, 'test', 'campaign-1', 'n', 'route-book', 'finished', 0, 3000000, 0, NULL, 0, 0, NULL, ?, ?, ?)`,
    )
    .run(runId, subjectId, addHoursIso(1), addHoursIso(0), addHoursIso(0));
}

describe("bag and rewards", () => {
  beforeEach(() => {
    process.env.TORQ_SQLITE_PATH = join(mkdtempSync(join(tmpdir(), "torq-")), "torq.sqlite");
    resetLocalDbForTests();
  });

  afterEach(() => {
    resetLocalDbForTests();
  });

  it("creates a guest subject from the cookie", () => {
    const created = getOrCreateSubjectFromGuestCookie(undefined);
    expect(created.setCookie).toBe(true);
    expect(lookupSubjectByGuestCookie(created.cookieValue)?.id).toBe(created.subject.id);
  });

  it("prices the sample field tee from the catalogue", () => {
    const variant = getVariantBySku("TORQ-FT-SAGE-M");
    expect(variant?.priceMinor).toBe(4000);
    const white = getVariantBySku("TORQ-FT-WHITE-M");
    expect(white?.colour).toBe("white");
    expect(white?.productSlug).toBe("field-tee");
    expect(variant?.sale).toBe(false);
    expect(variant?.gift).toBe(false);
    expect(variant?.mapping.state).toBe("mapped");
    expect(listPublishedVariants().length).toBeGreaterThan(0);
  });

  it("persists a priced bag and applies a mock reward once", () => {
    const { subject } = getOrCreateSubjectFromGuestCookie(undefined);
    const added = addBagLine({
      subjectId: subject.id,
      variantId: "var_field_tee_sage_m",
      quantity: 1,
    });
    expect(added.ok).toBe(true);
    const bag = getBagForSubject(subject.id);
    expect(bag.subtotal.amountMinor).toBe(4000);

    insertRun(subject.id, "run_test_claim");
    const issued = issueClaim({
      subjectId: subject.id,
      runId: "run_test_claim",
      percent: 15,
      distanceMm: 3_000_000,
      expiresAt: addHoursIso(48),
    });
    const applied = applyEntitlementToBag({
      subjectId: subject.id,
      entitlementId: issued.entitlementId,
      revision: bag.revision,
    });
    expect(applied.ok).toBe(true);
    const discounted = getBagForSubject(subject.id);
    expect(discounted.reward?.percent).toBe(15);
    expect(discounted.total.amountMinor).toBe(3400);

    const redeemed = recordMockRedemption({
      subjectId: subject.id,
      entitlementId: issued.entitlementId,
      bagRevision: discounted.revision,
      checkoutRef: "chk_test",
    });
    expect(redeemed.ok).toBe(true);
    expect(getBestReward(subject.id)).toBeNull();
  });

  it("reserves and spends inside a shared transaction", () => {
    const { subject } = getOrCreateSubjectFromGuestCookie(undefined);
    addBagLine({ subjectId: subject.id, variantId: "var_field_tee_sage_m", quantity: 1 });
    const bag = getBagForSubject(subject.id);
    insertRun(subject.id, "run_test_reserve");
    const issued = issueClaim({
      subjectId: subject.id,
      runId: "run_test_reserve",
      percent: 10,
      distanceMm: 1_500_000,
      expiresAt: addHoursIso(48),
    });
    const reserved = withLocalTransaction((db) =>
      reserveEntitlement({
        db,
        subjectId: subject.id,
        entitlementId: issued.entitlementId,
        bagRevision: bag.revision,
        checkoutRef: "chk_shared",
        idempotencyKey: "idem-1",
      }),
    );
    expect(reserved.ok).toBe(true);
    if (!reserved.ok) {
      return;
    }
    const spent = withLocalTransaction((db) =>
      spendEntitlementOnce({
        db,
        subjectId: subject.id,
        entitlementId: issued.entitlementId,
        reservationId: reserved.reservationId,
        checkoutRef: "chk_shared",
        orderRef: "ord_1",
        idempotencyKey: "idem-spend",
      }),
    );
    expect(spent.ok).toBe(true);
    const again = withLocalTransaction((db) =>
      spendEntitlementOnce({
        db,
        subjectId: subject.id,
        entitlementId: issued.entitlementId,
        reservationId: reserved.reservationId,
        checkoutRef: "chk_shared",
        orderRef: "ord_1",
        idempotencyKey: "idem-spend",
      }),
    );
    expect(again.ok && again.duplicate).toBe(true);
    expect(getLocalDb()).toBeTruthy();
  });
});
