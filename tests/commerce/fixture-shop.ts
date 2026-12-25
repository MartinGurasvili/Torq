import { DatabaseSync } from "node:sqlite";
import type {
  AppliedReward,
  Bag,
  BestReward,
  ReleaseReservationInput,
  ReserveEntitlementInput,
  ReserveEntitlementResult,
  RewardHistoryItem,
  SpendEntitlementOnceInput,
  SpendEntitlementOnceResult,
  Subject,
  VariantLookup,
} from "@/contracts/checkout";
import type { CommercePorts } from "@/server/services/commerce/ports";
import { migrateCommerceDb } from "@/server/services/commerce/migrate";
import { setCommerceDbForTests } from "@/server/services/commerce/db";
import { setCommercePortsForTests } from "@/server/services/commerce/runtime";

export const GUEST_A = "guest-cookie-a";
export const GUEST_B = "guest-cookie-b";
export const SUBJECT_A = "sub_a";
export const SUBJECT_B = "sub_b";
export const VARIANT_TEE = "var_field_tee_sage_m";
export const VARIANT_SALE = "var_sale_tee";
export const VARIANT_GIFT = "var_gift_card";
export const VARIANT_UNMAPPED = "var_unmapped";
export const VARIANT_CONFLICT = "var_conflict";
export const VARIANT_SOLDOUT = "var_soldout";

type FixtureLine = {
  id: string;
  variantId: string;
  quantity: number;
};

type FixtureBag = {
  id: string;
  revision: number;
  lines: FixtureLine[];
  rewardEntitlementId: string | null;
};

type FixtureEntitlement = {
  entitlementId: string;
  subjectId: string;
  campaignId: string;
  percent: 5 | 10 | 15 | 20 | 25;
  status: BestReward["status"];
  claimedAt: string;
  expiresAt: string;
  reservationId: string | null;
  spentAt: string | null;
  claimId: string;
};

export type FixtureShop = {
  db: DatabaseSync;
  ports: CommercePorts;
  now: Date;
  setNow(next: Date): void;
  putBag(subjectId: string, bag: FixtureBag): void;
  bumpRevision(subjectId: string): void;
  spendCount(): number;
};

const VARIANTS: Record<string, VariantLookup> = {
  [VARIANT_TEE]: variant({
    variantId: VARIANT_TEE,
    sku: "TORQ-SAMPLE-TEE-SAGE-M",
    title: "Field tee",
    colour: "sage",
    size: "M",
    priceMinor: 4000,
    stock: 4,
    available: true,
    sale: false,
    gift: false,
    mapping: "mapped",
  }),
  [VARIANT_SALE]: variant({
    variantId: VARIANT_SALE,
    sku: "TORQ-SALE-TEE",
    title: "Sale tee",
    colour: "sage",
    size: "M",
    priceMinor: 3000,
    stock: 2,
    available: true,
    sale: true,
    gift: false,
    mapping: "mapped",
  }),
  [VARIANT_GIFT]: variant({
    variantId: VARIANT_GIFT,
    sku: "TORQ-GIFT",
    title: "Gift card",
    colour: "n/a",
    size: "n/a",
    priceMinor: 4000,
    stock: 9,
    available: true,
    sale: false,
    gift: true,
    mapping: "mapped",
  }),
  [VARIANT_UNMAPPED]: variant({
    variantId: VARIANT_UNMAPPED,
    sku: "TORQ-UNMAPPED",
    title: "Unmapped tee",
    colour: "sage",
    size: "M",
    priceMinor: 4000,
    stock: 2,
    available: true,
    sale: false,
    gift: false,
    mapping: "unmapped",
  }),
  [VARIANT_CONFLICT]: variant({
    variantId: VARIANT_CONFLICT,
    sku: "TORQ-CONFLICT",
    title: "Conflict tee",
    colour: "sage",
    size: "L",
    priceMinor: 4000,
    stock: 2,
    available: true,
    sale: false,
    gift: false,
    mapping: "conflict",
  }),
  [VARIANT_SOLDOUT]: variant({
    variantId: VARIANT_SOLDOUT,
    sku: "TORQ-SAMPLE-TEE-SAGE-S",
    title: "Field tee",
    colour: "sage",
    size: "S",
    priceMinor: 4000,
    stock: 0,
    available: false,
    sale: false,
    gift: false,
    mapping: "mapped",
  }),
};

function variant(
  input: Omit<VariantLookup, "productId" | "productSlug" | "currency" | "mapping"> & {
    mapping: VariantLookup["mapping"]["state"];
  },
): VariantLookup {
  return {
    variantId: input.variantId,
    productId: "prod_field_tee",
    productSlug: "field-tee",
    title: input.title,
    sku: input.sku,
    colour: input.colour,
    size: input.size,
    priceMinor: input.priceMinor,
    currency: "GBP",
    stock: input.stock,
    available: input.available,
    sale: input.sale,
    gift: input.gift,
    mapping: {
      store: "local",
      variantRef: input.variantId,
      sku: input.sku,
      supplierDesign: input.mapping === "mapped" ? "design_sample" : null,
      supplierVariant: input.mapping === "mapped" ? "sup_sage_m" : null,
      state: input.mapping,
    },
  };
}

export function createFixtureShop(options?: {
  settlementAvailable?: boolean;
}): FixtureShop {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON;");
  migrateCommerceDb(db);

  const subjects = new Map<string, Subject>([
    [
      GUEST_A,
      {
        id: SUBJECT_A,
        guestDigest: "digest-a",
        createdAt: "2026-12-24T12:00:00.000Z",
        expiresAt: null,
      },
    ],
    [
      GUEST_B,
      {
        id: SUBJECT_B,
        guestDigest: "digest-b",
        createdAt: "2026-12-24T12:00:00.000Z",
        expiresAt: null,
      },
    ],
  ]);

  const bags = new Map<string, FixtureBag>();
  const entitlements = new Map<string, FixtureEntitlement>();
  const reservations = new Map<
    string,
    { key: string; digest: string; reservationId: string }
  >();
  let now = new Date("2026-12-24T14:00:00.000Z");
  let spends = 0;
  const settlementAvailable = options?.settlementAvailable ?? true;

  function bagView(subjectId: string): Bag {
    const stored = bags.get(subjectId) ?? {
      id: `bag_${subjectId}`,
      revision: 1,
      lines: [],
      rewardEntitlementId: null,
    };
    const lines = stored.lines.map((line) => {
      const item = VARIANTS[line.variantId];
      const unit = item?.priceMinor ?? 0;
      return {
        id: line.id,
        variantId: line.variantId,
        productSlug: item?.productSlug ?? "unknown",
        title: item?.title ?? "Unknown",
        colour: item?.colour ?? "",
        size: item?.size ?? "",
        quantity: line.quantity,
        unitPrice: { amountMinor: unit, currency: "GBP" as const },
        linePrice: { amountMinor: unit * line.quantity, currency: "GBP" as const },
        available: Boolean(item?.available && (item?.stock ?? 0) >= line.quantity),
      };
    });
    const subtotal = lines.reduce((sum, line) => sum + line.linePrice.amountMinor, 0);
    const entitlement = stored.rewardEntitlementId
      ? entitlements.get(stored.rewardEntitlementId)
      : undefined;
    let reward: AppliedReward = null;
    let discount = 0;
    if (entitlement && entitlement.status !== "spent") {
      const eligible = stored.lines.reduce((sum, line) => {
        const item = VARIANTS[line.variantId];
        if (!item || item.sale || item.gift) {
          return sum;
        }
        return sum + item.priceMinor * line.quantity;
      }, 0);
      discount = Math.floor((eligible * entitlement.percent) / 100);
      reward = {
        entitlementId: entitlement.entitlementId,
        percent: entitlement.percent,
        expiresAt: entitlement.expiresAt,
        eligibleSubtotal: { amountMinor: eligible, currency: "GBP" },
        discount: { amountMinor: discount, currency: "GBP" },
        status: "applied",
      };
    }
    return {
      id: stored.id,
      revision: stored.revision,
      lines,
      subtotal: { amountMinor: subtotal, currency: "GBP" },
      reward,
      total: { amountMinor: subtotal - discount, currency: "GBP" },
      warnings: [],
    };
  }

  const ports: CommercePorts = {
    lookupSubjectByGuestCookie(cookie) {
      if (!cookie) {
        return null;
      }
      return subjects.get(cookie) ?? null;
    },
    getBagForSubject(subjectId) {
      return bagView(subjectId);
    },
    getBagRevision(subjectId) {
      return bags.get(subjectId)?.revision ?? 1;
    },
    getVariantById(variantId) {
      return VARIANTS[variantId] ?? null;
    },
    getBestReward(subjectId) {
      const found = [...entitlements.values()].find(
        (item) =>
          item.subjectId === subjectId &&
          (item.status === "available" || item.status === "reserved"),
      );
      return found
        ? {
            entitlementId: found.entitlementId,
            subjectId: found.subjectId,
            campaignId: found.campaignId,
            percent: found.percent,
            status: found.status,
            claimedAt: found.claimedAt,
            expiresAt: found.expiresAt,
            reservationId: found.reservationId,
          }
        : null;
    },
    getActiveEntitlement(subjectId) {
      return bagView(subjectId).reward;
    },
    listOwnRewardHistory(subjectId) {
      return [...entitlements.values()]
        .filter((item) => item.subjectId === subjectId)
        .map(
          (item): RewardHistoryItem => ({
            entitlementId: item.entitlementId,
            claimId: item.claimId,
            runId: null,
            percent: item.percent,
            status: item.status,
            claimedAt: item.claimedAt,
            expiresAt: item.expiresAt,
            spentAt: item.spentAt,
          }),
        );
    },
    reserveEntitlement: settlementAvailable
      ? (input: ReserveEntitlementInput): ReserveEntitlementResult => {
          const entitlement = entitlements.get(input.entitlementId);
          if (!entitlement || entitlement.subjectId !== input.subjectId) {
            return { ok: false, code: "NOT_FOUND" };
          }
          if (Date.parse(entitlement.expiresAt) <= now.getTime()) {
            return { ok: false, code: "EXPIRED" };
          }
          if (entitlement.status === "spent") {
            return { ok: false, code: "SPENT" };
          }
          const bag = bags.get(input.subjectId);
          if (!bag || bag.revision !== input.bagRevision) {
            return { ok: false, code: "STALE_BAG" };
          }
          const digest = `${input.entitlementId}:${input.bagRevision}:${input.checkoutRef}`;
          const existing = reservations.get(`${input.subjectId}:${input.idempotencyKey}`);
          if (existing) {
            if (existing.digest !== digest) {
              return { ok: false, code: "CONFLICT" };
            }
            return {
              ok: true,
              reservationId: existing.reservationId,
              bagRevision: input.bagRevision,
              duplicate: true,
            };
          }
          if (entitlement.status === "reserved") {
            return { ok: false, code: "CONFLICT" };
          }
          const reservationId = `rsv_${input.checkoutRef}`;
          entitlement.status = "reserved";
          entitlement.reservationId = reservationId;
          reservations.set(`${input.subjectId}:${input.idempotencyKey}`, {
            key: input.idempotencyKey,
            digest,
            reservationId,
          });
          return {
            ok: true,
            reservationId,
            bagRevision: input.bagRevision,
            duplicate: false,
          };
        }
      : null,
    spendEntitlementOnce: settlementAvailable
      ? (input: SpendEntitlementOnceInput): SpendEntitlementOnceResult => {
          const entitlement = entitlements.get(input.entitlementId);
          if (!entitlement || entitlement.subjectId !== input.subjectId) {
            return { ok: false, code: "NOT_FOUND" };
          }
          if (entitlement.status === "spent") {
            spends += 0;
            return {
              ok: true,
              ledgerEventKey: `led_${input.checkoutRef}`,
              duplicate: true,
            };
          }
          if (entitlement.reservationId !== input.reservationId) {
            return { ok: false, code: "NO_RESERVATION" };
          }
          entitlement.status = "spent";
          entitlement.spentAt = now.toISOString();
          spends += 1;
          return {
            ok: true,
            ledgerEventKey: `led_${input.checkoutRef}`,
            duplicate: false,
          };
        }
      : null,
    releaseReservation: settlementAvailable
      ? (input: ReleaseReservationInput) => {
          const entitlement = [...entitlements.values()].find(
            (item) => item.reservationId === input.reservationId,
          );
          if (!entitlement) {
            return { ok: false, code: "NOT_FOUND" };
          }
          if (entitlement.status === "spent") {
            return { ok: false, code: "SPENT" };
          }
          entitlement.status = "available";
          entitlement.reservationId = null;
          return { ok: true };
        }
      : null,
    removePurchasedBagLines(input) {
      const bag = bags.get(input.subjectId);
      if (!bag || bag.id !== input.bagId) {
        return { ok: false, code: "NOT_FOUND" };
      }
      for (const purchased of input.lines) {
        const line = bag.lines.find((item) => item.variantId === purchased.variantId);
        if (!line) {
          continue;
        }
        const remaining = line.quantity - purchased.quantity;
        if (remaining <= 0) {
          bag.lines = bag.lines.filter((item) => item.id !== line.id);
        } else {
          line.quantity = remaining;
        }
      }
      if (
        bag.lines.length === 0 ||
        (input.entitlementId != null && bag.rewardEntitlementId === input.entitlementId)
      ) {
        bag.rewardEntitlementId = null;
      }
      bag.revision += 1;
      return { ok: true };
    },
  };

  const shop: FixtureShop = {
    db,
    ports,
    get now() {
      return now;
    },
    setNow(next) {
      now = next;
    },
    putBag(subjectId, bag) {
      bags.set(subjectId, bag);
    },
    bumpRevision(subjectId) {
      const bag = bags.get(subjectId);
      if (bag) {
        bag.revision += 1;
      }
    },
    spendCount() {
      return spends;
    },
  };

  bags.set(SUBJECT_A, {
    id: "bag_a",
    revision: 3,
    lines: [{ id: "ln_a", variantId: VARIANT_TEE, quantity: 1 }],
    rewardEntitlementId: "ent_15",
  });
  bags.set(SUBJECT_B, {
    id: "bag_b",
    revision: 1,
    lines: [{ id: "ln_b", variantId: VARIANT_TEE, quantity: 1 }],
    rewardEntitlementId: null,
  });
  entitlements.set("ent_15", {
    entitlementId: "ent_15",
    subjectId: SUBJECT_A,
    campaignId: "camp_local",
    percent: 15,
    status: "available",
    claimedAt: "2026-12-24T13:00:00.000Z",
    expiresAt: "2026-12-26T13:00:00.000Z",
    reservationId: null,
    spentAt: null,
    claimId: "clm_15",
  });

  setCommerceDbForTests(db);
  setCommercePortsForTests(ports, () => now);
  return shop;
}

export function sampleRuntime(shop: FixtureShop) {
  return {
    db: shop.db,
    ports: shop.ports,
    now: () => shop.now,
    withTransaction<T>(fn: (db: DatabaseSync) => T): T {
      shop.db.exec("BEGIN IMMEDIATE;");
      try {
        const result = fn(shop.db);
        shop.db.exec("COMMIT;");
        return result;
      } catch (error) {
        shop.db.exec("ROLLBACK;");
        throw error;
      }
    },
  };
}
