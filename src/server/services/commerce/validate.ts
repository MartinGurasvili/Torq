import type { Bag, VariantLookup } from "@/contracts/checkout";
import { CommerceError } from "./errors";
import type { CommercePorts } from "./ports";

export type ValidatedLine = {
  variantId: string;
  sku: string;
  title: string;
  colour: string;
  size: string;
  quantity: number;
  unitMinor: number;
  lineMinor: number;
  sale: boolean;
  gift: boolean;
  mappingState: VariantLookup["mapping"]["state"];
};

export type ValidatedBag = {
  bag: Bag;
  lines: ValidatedLine[];
  subtotalMinor: number;
  discountMinor: number;
  totalMinor: number;
  entitlementId: string | null;
  percent: number | null;
};

export function validateBagForCheckout(
  ports: CommercePorts,
  subjectId: string,
  expectedRevision: number,
  now: Date,
): ValidatedBag {
  const bag = ports.getBagForSubject(subjectId);
  if (bag.revision !== expectedRevision) {
    throw new CommerceError(
      "STALE_BAG",
      "The bag changed. Review the latest contents before checkout.",
    );
  }
  if (bag.lines.length === 0) {
    throw new CommerceError("EMPTY_BAG", "The bag is empty.");
  }

  const lines: ValidatedLine[] = [];
  let subtotalMinor = 0;
  let eligibleMinor = 0;

  for (const line of bag.lines) {
    const variant = ports.getVariantById(line.variantId);
    if (!variant) {
      throw new CommerceError(
        "UNMAPPED",
        "A bag line is missing from the catalogue.",
      );
    }
    if (variant.mapping.state !== "mapped") {
      throw new CommerceError(
        "UNMAPPED",
        "Unmapped or conflicting catalogue lines block checkout.",
      );
    }
    if (!variant.available || variant.stock < line.quantity || !line.available) {
      throw new CommerceError(
        "UNAVAILABLE_LINE",
        "A bag line is no longer available in the requested quantity.",
      );
    }
    if (variant.currency !== "GBP" || line.unitPrice.currency !== "GBP") {
      throw new CommerceError("INVALID", "Checkout supports GBP only.");
    }
    const unitMinor = variant.priceMinor;
    const lineMinor = unitMinor * line.quantity;
    subtotalMinor += lineMinor;
    if (!variant.sale && !variant.gift) {
      eligibleMinor += lineMinor;
    }
    lines.push({
      variantId: variant.variantId,
      sku: variant.sku,
      title: variant.title,
      colour: variant.colour,
      size: variant.size,
      quantity: line.quantity,
      unitMinor,
      lineMinor,
      sale: variant.sale,
      gift: variant.gift,
      mappingState: variant.mapping.state,
    });
  }

  let discountMinor = 0;
  let entitlementId: string | null = null;
  let percent: number | null = null;

  if (bag.reward) {
    const expires = Date.parse(bag.reward.expiresAt);
    if (!Number.isFinite(expires) || expires <= now.getTime()) {
      throw new CommerceError(
        "EXPIRED_REWARD",
        "The applied reward has expired.",
      );
    }
    const active = ports.getActiveEntitlement(subjectId);
    if (!active || active.entitlementId !== bag.reward.entitlementId) {
      throw new CommerceError(
        "CONFLICT",
        "The applied reward no longer matches the bag.",
      );
    }
    if (eligibleMinor <= 0) {
      throw new CommerceError(
        "INELIGIBLE",
        "The applied reward does not cover sale or gift lines.",
      );
    }
    discountMinor = Math.floor((eligibleMinor * bag.reward.percent) / 100);
    entitlementId = bag.reward.entitlementId;
    percent = bag.reward.percent;
  }

  return {
    bag,
    lines,
    subtotalMinor,
    discountMinor,
    totalMinor: subtotalMinor - discountMinor,
    entitlementId,
    percent,
  };
}
