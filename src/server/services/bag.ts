import type { Bag, BagLine } from "@/contracts/checkout";
import { getLocalDb, withLocalTransaction } from "@/server/adapters/local/db";
import { gbp } from "@/lib/money";
import { nowIso, randomId } from "@/server/ids";
import { getBestReward } from "@/server/rewards/entitlements";
import { getVariantById } from "@/server/services/catalogue";

type BagRow = {
  id: string;
  subject_id: string;
  revision: number;
  applied_entitlement_id: string | null;
};

function ensureBag(subjectId: string): BagRow {
  const database = getLocalDb();
  const existing = database
    .prepare(`SELECT id, subject_id, revision, applied_entitlement_id FROM bags WHERE subject_id = ?`)
    .get(subjectId) as BagRow | undefined;
  if (existing) {
    return existing;
  }
  const id = randomId("bag");
  database
    .prepare(
      `INSERT INTO bags (id, subject_id, revision, applied_entitlement_id, updated_at) VALUES (?, ?, 1, NULL, ?)`,
    )
    .run(id, subjectId, nowIso());
  return { id, subject_id: subjectId, revision: 1, applied_entitlement_id: null };
}

export function getBagRevision(subjectId: string): number {
  return ensureBag(subjectId).revision;
}

export function getBagForSubject(subjectId: string): Bag {
  const bag = ensureBag(subjectId);
  const rows = getLocalDb()
    .prepare(`SELECT id, variant_id, quantity FROM bag_lines WHERE bag_id = ? ORDER BY id`)
    .all(bag.id) as Array<{ id: string; variant_id: string; quantity: number }>;

  const warnings: string[] = [];
  const lines: BagLine[] = [];
  let subtotal = 0;
  let eligible = 0;

  for (const row of rows) {
    const variant = getVariantById(row.variant_id);
    if (!variant) {
      warnings.push("A bag line is no longer in the catalogue.");
      continue;
    }
    const available = variant.available && variant.stock >= row.quantity;
    if (!available) {
      warnings.push(`${variant.title} ${variant.colour} ${variant.size} is unavailable in that quantity.`);
    }
    if (variant.mapping.state !== "mapped") {
      warnings.push(`${variant.sku} is not mapped for checkout.`);
    }
    const linePrice = variant.priceMinor * row.quantity;
    subtotal += linePrice;
    if (available && !variant.sale && !variant.gift) {
      eligible += linePrice;
    }
    lines.push({
      id: row.id,
      variantId: variant.variantId,
      productSlug: variant.productSlug,
      title: variant.title,
      colour: variant.colour,
      size: variant.size,
      quantity: row.quantity,
      unitPrice: gbp(variant.priceMinor),
      linePrice: gbp(linePrice),
      available,
    });
  }

  let reward: Bag["reward"] = null;
  let discount = 0;
  if (bag.applied_entitlement_id) {
    const best = getBestReward(subjectId);
    if (best && best.entitlementId === bag.applied_entitlement_id && eligible > 0) {
      discount = Math.floor((eligible * best.percent) / 100);
      reward = {
        entitlementId: best.entitlementId,
        percent: best.percent,
        expiresAt: best.expiresAt,
        eligibleSubtotal: gbp(eligible),
        discount: gbp(discount),
        status: "applied",
      };
    } else {
      warnings.push("The applied reward is no longer available.");
    }
  }

  return {
    id: bag.id,
    revision: bag.revision,
    lines,
    subtotal: gbp(subtotal),
    reward,
    total: gbp(Math.max(0, subtotal - discount)),
    warnings,
  };
}

export function addBagLine(args: {
  subjectId: string;
  variantId: string;
  quantity: number;
  revision?: number;
}): { ok: true; bag: Bag } | { ok: false; code: "INVALID" | "STALE_BAG" | "UNAVAILABLE" | "NOT_FOUND" } {
  if (!Number.isInteger(args.quantity) || args.quantity < 1 || args.quantity > 8) {
    return { ok: false, code: "INVALID" };
  }
  const variant = getVariantById(args.variantId);
  if (!variant) {
    return { ok: false, code: "NOT_FOUND" };
  }
  if (!variant.available || variant.mapping.state !== "mapped") {
    return { ok: false, code: "UNAVAILABLE" };
  }
  return withLocalTransaction(() => {
    const bag = ensureBag(args.subjectId);
    if (args.revision !== undefined && args.revision !== bag.revision) {
      return { ok: false, code: "STALE_BAG" };
    }
    const existing = getLocalDb()
      .prepare(`SELECT id, quantity FROM bag_lines WHERE bag_id = ? AND variant_id = ?`)
      .get(bag.id, args.variantId) as { id: string; quantity: number } | undefined;
    const nextQty = (existing?.quantity ?? 0) + args.quantity;
    if (nextQty > variant.stock || nextQty > 8) {
      return { ok: false, code: "UNAVAILABLE" };
    }
    if (existing) {
      getLocalDb().prepare(`UPDATE bag_lines SET quantity = ? WHERE id = ?`).run(nextQty, existing.id);
    } else {
      getLocalDb()
        .prepare(`INSERT INTO bag_lines (id, bag_id, variant_id, quantity) VALUES (?, ?, ?, ?)`)
        .run(randomId("line"), bag.id, args.variantId, args.quantity);
    }
    getLocalDb()
      .prepare(`UPDATE bags SET revision = revision + 1, updated_at = ? WHERE id = ?`)
      .run(nowIso(), bag.id);
    return { ok: true, bag: getBagForSubject(args.subjectId) };
  });
}

export function updateBagLine(args: {
  subjectId: string;
  lineId: string;
  quantity: number;
  revision: number;
}): { ok: true; bag: Bag } | { ok: false; code: "INVALID" | "STALE_BAG" | "UNAVAILABLE" | "NOT_FOUND" } {
  if (!Number.isInteger(args.quantity) || args.quantity < 0 || args.quantity > 8) {
    return { ok: false, code: "INVALID" };
  }
  return withLocalTransaction(() => {
    const bag = ensureBag(args.subjectId);
    if (bag.revision !== args.revision) {
      return { ok: false, code: "STALE_BAG" };
    }
    const line = getLocalDb()
      .prepare(`SELECT id, variant_id FROM bag_lines WHERE id = ? AND bag_id = ?`)
      .get(args.lineId, bag.id) as { id: string; variant_id: string } | undefined;
    if (!line) {
      return { ok: false, code: "NOT_FOUND" };
    }
    if (args.quantity === 0) {
      getLocalDb().prepare(`DELETE FROM bag_lines WHERE id = ?`).run(line.id);
    } else {
      const variant = getVariantById(line.variant_id);
      if (!variant || variant.stock < args.quantity) {
        return { ok: false, code: "UNAVAILABLE" };
      }
      getLocalDb().prepare(`UPDATE bag_lines SET quantity = ? WHERE id = ?`).run(args.quantity, line.id);
    }
    getLocalDb()
      .prepare(`UPDATE bags SET revision = revision + 1, updated_at = ? WHERE id = ?`)
      .run(nowIso(), bag.id);
    return { ok: true, bag: getBagForSubject(args.subjectId) };
  });
}

export function removeBagLine(args: {
  subjectId: string;
  lineId: string;
  revision: number;
}): { ok: true; bag: Bag } | { ok: false; code: "STALE_BAG" | "NOT_FOUND" } {
  const result = updateBagLine({ ...args, quantity: 0 });
  if (!result.ok && result.code === "INVALID") {
    return { ok: false, code: "NOT_FOUND" };
  }
  return result as { ok: true; bag: Bag } | { ok: false; code: "STALE_BAG" | "NOT_FOUND" };
}

export function removePurchasedBagLines(input: {
  db: ReturnType<typeof getLocalDb>;
  subjectId: string;
  bagId: string;
  lines: Array<{ variantId: string; quantity: number }>;
  entitlementId?: string | null;
}): { ok: true } | { ok: false; code: "NOT_FOUND" } {
  const bag = input.db
    .prepare(
      `SELECT id, subject_id, applied_entitlement_id FROM bags WHERE id = ? AND subject_id = ?`,
    )
    .get(input.bagId, input.subjectId) as
    | { id: string; subject_id: string; applied_entitlement_id: string | null }
    | undefined;
  if (!bag) {
    return { ok: false, code: "NOT_FOUND" };
  }

  for (const purchased of input.lines) {
    if (!Number.isInteger(purchased.quantity) || purchased.quantity < 1) {
      continue;
    }
    const line = input.db
      .prepare(`SELECT id, quantity FROM bag_lines WHERE bag_id = ? AND variant_id = ?`)
      .get(bag.id, purchased.variantId) as { id: string; quantity: number } | undefined;
    if (!line) {
      continue;
    }
    const remaining = line.quantity - purchased.quantity;
    if (remaining <= 0) {
      input.db.prepare(`DELETE FROM bag_lines WHERE id = ?`).run(line.id);
    } else {
      input.db.prepare(`UPDATE bag_lines SET quantity = ? WHERE id = ?`).run(remaining, line.id);
    }
  }

  const leftover = input.db
    .prepare(`SELECT COUNT(*) AS n FROM bag_lines WHERE bag_id = ?`)
    .get(bag.id) as { n: number };
  const clearReward =
    leftover.n === 0 ||
    (input.entitlementId != null && bag.applied_entitlement_id === input.entitlementId);
  input.db
    .prepare(
      `UPDATE bags
       SET revision = revision + 1,
           applied_entitlement_id = CASE WHEN ? THEN NULL ELSE applied_entitlement_id END,
           updated_at = ?
       WHERE id = ?`,
    )
    .run(clearReward ? 1 : 0, nowIso(), bag.id);
  return { ok: true };
}
