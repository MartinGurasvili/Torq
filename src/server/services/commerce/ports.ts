import type { DatabaseSync } from "node:sqlite";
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

export type CommercePorts = {
  lookupSubjectByGuestCookie(cookieValue: string | undefined): Subject | null;
  getBagForSubject(subjectId: string): Bag;
  getBagRevision(subjectId: string): number;
  getVariantById(variantId: string): VariantLookup | null;
  getBestReward(subjectId: string): BestReward | null;
  getActiveEntitlement(subjectId: string): AppliedReward;
  listOwnRewardHistory(subjectId: string): RewardHistoryItem[];
  reserveEntitlement:
    | ((input: ReserveEntitlementInput) => ReserveEntitlementResult)
    | null;
  spendEntitlementOnce:
    | ((input: SpendEntitlementOnceInput) => SpendEntitlementOnceResult)
    | null;
  releaseReservation:
    | ((
        input: ReleaseReservationInput,
      ) => { ok: true } | { ok: false; code: "NOT_FOUND" | "SPENT" | "CONFLICT" })
    | null;
  removePurchasedBagLines:
    | ((input: {
        db: DatabaseSync;
        subjectId: string;
        bagId: string;
        lines: Array<{ variantId: string; quantity: number }>;
        entitlementId?: string | null;
      }) => { ok: true } | { ok: false; code: "NOT_FOUND" })
    | null;
};

export type CommerceRuntime = {
  db: DatabaseSync;
  withTransaction<T>(fn: (db: DatabaseSync) => T): T;
  ports: CommercePorts;
  now(): Date;
};
