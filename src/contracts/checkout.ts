/**
 * Shared commerce ↔ vertical-slice contracts.
 * Implementations live in the paths named by comments.
 * Commerce owns account/checkout/order routes and tables.
 * Vertical slice owns subject, bag, catalogue, entitlement writes.
 */

import type { DatabaseSync } from "node:sqlite";

export const GUEST_COOKIE = "torq_guest";

export type Money = { amountMinor: number; currency: "GBP" };

export type RewardPercent = 5 | 10 | 15 | 20 | 25;

export type Subject = {
  id: string;
  guestDigest: string;
  createdAt: string;
  expiresAt: string | null;
};

export type BagLine = {
  id: string;
  variantId: string;
  productSlug: string;
  title: string;
  colour: string;
  size: string;
  quantity: number;
  unitPrice: Money;
  linePrice: Money;
  available: boolean;
};

export type AppliedReward = {
  entitlementId: string;
  percent: RewardPercent;
  expiresAt: string;
  eligibleSubtotal: Money;
  discount: Money;
  status: "applied";
} | null;

export type Bag = {
  id: string;
  revision: number;
  lines: BagLine[];
  subtotal: Money;
  reward: AppliedReward;
  total: Money;
  warnings: string[];
};

export type VariantMapping = {
  store: "local";
  variantRef: string;
  sku: string;
  supplierDesign: string | null;
  supplierVariant: string | null;
  state: "mapped" | "unmapped" | "conflict";
};

export type VariantLookup = {
  variantId: string;
  productId: string;
  productSlug: string;
  title: string;
  sku: string;
  colour: string;
  size: string;
  priceMinor: number;
  currency: "GBP";
  stock: number;
  available: boolean;
  sale: boolean;
  gift: boolean;
  mapping: VariantMapping;
};

export type BestReward = {
  entitlementId: string;
  subjectId: string;
  campaignId: string;
  percent: RewardPercent;
  status: "available" | "reserved" | "spent" | "expired" | "superseded";
  claimedAt: string;
  expiresAt: string;
  reservationId: string | null;
};

export type RewardHistoryItem = {
  entitlementId: string;
  claimId: string;
  runId: string | null;
  percent: RewardPercent;
  status: BestReward["status"];
  claimedAt: string;
  expiresAt: string;
  spentAt: string | null;
};

export type ReserveEntitlementInput = {
  db: DatabaseSync;
  subjectId: string;
  entitlementId: string;
  bagRevision: number;
  checkoutRef: string;
  idempotencyKey: string;
};

export type ReserveEntitlementResult =
  | { ok: true; reservationId: string; bagRevision: number; duplicate: boolean }
  | {
      ok: false;
      code: "NOT_FOUND" | "EXPIRED" | "SPENT" | "CONFLICT" | "STALE_BAG" | "INELIGIBLE";
    };

export type SpendEntitlementOnceInput = {
  db: DatabaseSync;
  subjectId: string;
  entitlementId: string;
  reservationId: string;
  checkoutRef: string;
  orderRef: string;
  idempotencyKey: string;
};

export type SpendEntitlementOnceResult =
  | { ok: true; ledgerEventKey: string; duplicate: boolean }
  | { ok: false; code: "NOT_FOUND" | "EXPIRED" | "SPENT" | "CONFLICT" | "NO_RESERVATION" };

export type ReleaseReservationInput = {
  db: DatabaseSync;
  subjectId: string;
  reservationId: string;
  checkoutRef: string;
  reason: "cancelled" | "expired" | "abandoned";
};

export type MockRedemptionResult =
  | { ok: true; reservationId: string; ledgerEventKey: string }
  | { ok: false; code: string };

/** Implemented by `@/server/adapters/local/db`. */
export type LocalDbContract = {
  localSqlitePath(): string;
  getLocalDb(): DatabaseSync;
  withLocalTransaction<T>(fn: (db: DatabaseSync) => T): T;
  migrateLocalDb(db: DatabaseSync): void;
};

/** Implemented by `@/server/services/subject`. */
export type SubjectContract = {
  lookupSubjectByGuestCookie(cookieValue: string | undefined): Subject | null;
  getOrCreateSubjectFromGuestCookie(cookieValue: string | undefined): {
    subject: Subject;
    cookieValue: string;
    setCookie: boolean;
  };
  readGuestCookieFromHeader(cookieHeader: string | null): string | undefined;
  getSubjectFromRequestCookies(): Promise<Subject | null>;
};

/** Implemented by `@/server/services/bag`. */
export type BagContract = {
  getBagForSubject(subjectId: string): Bag;
  getBagRevision(subjectId: string): number;
};

/** Implemented by `@/server/services/catalogue`. */
export type CatalogueContract = {
  getVariantById(variantId: string): VariantLookup | null;
  getVariantBySku(sku: string): VariantLookup | null;
  listPublishedVariants(): VariantLookup[];
};

/** Implemented by `@/server/rewards/entitlements`. */
export type EntitlementContract = {
  getBestReward(subjectId: string): BestReward | null;
  getActiveEntitlement(subjectId: string): AppliedReward;
  listOwnRewardHistory(subjectId: string): RewardHistoryItem[];
  reserveEntitlement(input: ReserveEntitlementInput): ReserveEntitlementResult;
  spendEntitlementOnce(input: SpendEntitlementOnceInput): SpendEntitlementOnceResult;
  releaseReservation(
    input: ReleaseReservationInput,
  ): { ok: true } | { ok: false; code: "NOT_FOUND" | "SPENT" | "CONFLICT" };
  recordMockRedemption(args: {
    subjectId: string;
    entitlementId: string;
    bagRevision: number;
    checkoutRef: string;
  }): MockRedemptionResult;
};
