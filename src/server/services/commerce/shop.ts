import type { CommercePorts } from "./ports";
import {
  lookupSubjectByGuestCookie,
  readGuestCookieFromHeader,
} from "@/server/services/subject";
import {
  getBagForSubject,
  getBagRevision,
  removePurchasedBagLines,
} from "@/server/services/bag";
import { getVariantById } from "@/server/services/catalogue";
import {
  getActiveEntitlement,
  getBestReward,
  listOwnRewardHistory,
  releaseReservation,
  reserveEntitlement,
  spendEntitlementOnce,
} from "@/server/rewards/entitlements";

export async function loadShopPorts(): Promise<CommercePorts> {
  return {
    lookupSubjectByGuestCookie,
    getBagForSubject,
    getBagRevision,
    getVariantById,
    getBestReward,
    getActiveEntitlement,
    listOwnRewardHistory,
    reserveEntitlement,
    spendEntitlementOnce,
    releaseReservation,
    removePurchasedBagLines,
  };
}

export async function readGuestCookieFromRequest(
  request: Request,
): Promise<string | undefined> {
  return readGuestCookieFromHeader(request.headers.get("cookie"));
}

