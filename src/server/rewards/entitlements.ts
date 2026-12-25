import type { DatabaseSync } from "node:sqlite";
import type {
  AppliedReward,
  BestReward,
  MockRedemptionResult,
  ReleaseReservationInput,
  ReserveEntitlementInput,
  ReserveEntitlementResult,
  RewardHistoryItem,
  RewardPercent,
  SpendEntitlementOnceInput,
  SpendEntitlementOnceResult,
} from "@/contracts/checkout";
import { getLocalDb, withLocalTransaction } from "@/server/adapters/local/db";
import { nowIso, randomId, sha256Hex } from "@/server/ids";
import { CAMPAIGN_ID } from "@/server/rewards/campaign";
import { getVariantById } from "@/server/services/catalogue";

type EntitlementRow = {
  id: string;
  subject_id: string;
  campaign_id: string;
  claim_id: string;
  percent: number;
  status: BestReward["status"];
  claimed_at: string;
  expires_at: string;
  reservation_id: string | null;
  spent_at: string | null;
};

function asPercent(value: number): RewardPercent {
  if (value === 5 || value === 10 || value === 15 || value === 20 || value === 25) {
    return value;
  }
  throw new Error("invalid reward percent");
}

function refreshExpiry(database: DatabaseSync, row: EntitlementRow): EntitlementRow {
  if (
    (row.status === "available" || row.status === "reserved") &&
    Date.parse(row.expires_at) <= Date.now()
  ) {
    database
      .prepare(`UPDATE entitlements SET status = 'expired' WHERE id = ? AND status IN ('available', 'reserved')`)
      .run(row.id);
    return { ...row, status: "expired" };
  }
  return row;
}

function mapBest(row: EntitlementRow): BestReward {
  return {
    entitlementId: row.id,
    subjectId: row.subject_id,
    campaignId: row.campaign_id,
    percent: asPercent(row.percent),
    status: row.status,
    claimedAt: row.claimed_at,
    expiresAt: row.expires_at,
    reservationId: row.reservation_id,
  };
}

export function getBestReward(subjectId: string): BestReward | null {
  const database = getLocalDb();
  const rows = database
    .prepare(
      `SELECT id, subject_id, campaign_id, claim_id, percent, status, claimed_at, expires_at, reservation_id, spent_at
       FROM entitlements
       WHERE subject_id = ? AND campaign_id = ?
       ORDER BY percent DESC, claimed_at DESC`,
    )
    .all(subjectId, CAMPAIGN_ID) as EntitlementRow[];
  for (const raw of rows) {
    const row = refreshExpiry(database, raw);
    if (row.status === "available" || row.status === "reserved") {
      return mapBest(row);
    }
  }
  return null;
}

export function listOwnRewardHistory(subjectId: string): RewardHistoryItem[] {
  const database = getLocalDb();
  const rows = database
    .prepare(
      `SELECT e.id, e.claim_id, e.percent, e.status, e.claimed_at, e.expires_at, e.spent_at, c.run_id
       FROM entitlements e
       JOIN claims c ON c.id = e.claim_id
       WHERE e.subject_id = ?
       ORDER BY e.claimed_at DESC`,
    )
    .all(subjectId) as Array<{
    id: string;
    claim_id: string;
    percent: number;
    status: BestReward["status"];
    claimed_at: string;
    expires_at: string;
    spent_at: string | null;
    run_id: string;
  }>;
  return rows.map((row) => {
    const expired =
      (row.status === "available" || row.status === "reserved") && Date.parse(row.expires_at) <= Date.now();
    return {
      entitlementId: row.id,
      claimId: row.claim_id,
      runId: row.run_id,
      percent: asPercent(row.percent),
      status: expired ? "expired" : row.status,
      claimedAt: row.claimed_at,
      expiresAt: row.expires_at,
      spentAt: row.spent_at,
    };
  });
}

function eligibleSubtotal(subjectId: string): number {
  const bag = getLocalDb()
    .prepare(`SELECT id FROM bags WHERE subject_id = ?`)
    .get(subjectId) as { id: string } | undefined;
  if (!bag) {
    return 0;
  }
  const rows = getLocalDb()
    .prepare(`SELECT variant_id, quantity FROM bag_lines WHERE bag_id = ?`)
    .all(bag.id) as Array<{ variant_id: string; quantity: number }>;
  let total = 0;
  for (const row of rows) {
    const variant = getVariantById(row.variant_id);
    if (!variant || variant.sale || variant.gift || !variant.available || variant.stock < row.quantity) {
      continue;
    }
    total += variant.priceMinor * row.quantity;
  }
  return total;
}

export function getActiveEntitlement(subjectId: string): AppliedReward {
  const bag = getLocalDb()
    .prepare(`SELECT applied_entitlement_id FROM bags WHERE subject_id = ?`)
    .get(subjectId) as { applied_entitlement_id: string | null } | undefined;
  if (!bag?.applied_entitlement_id) {
    return null;
  }
  const best = getBestReward(subjectId);
  if (!best || best.entitlementId !== bag.applied_entitlement_id) {
    return null;
  }
  const eligible = eligibleSubtotal(subjectId);
  if (eligible <= 0) {
    return null;
  }
  const discount = Math.floor((eligible * best.percent) / 100);
  return {
    entitlementId: best.entitlementId,
    percent: best.percent,
    expiresAt: best.expiresAt,
    eligibleSubtotal: { amountMinor: eligible, currency: "GBP" },
    discount: { amountMinor: discount, currency: "GBP" },
    status: "applied",
  };
}

export function applyEntitlementToBag(args: {
  subjectId: string;
  entitlementId: string;
  revision: number;
}): { ok: true } | { ok: false; code: "NOT_FOUND" | "EXPIRED" | "SPENT" | "CONFLICT" | "STALE_BAG" | "INELIGIBLE" } {
  return withLocalTransaction((database) => {
    const bag = database
      .prepare(`SELECT id, revision, applied_entitlement_id FROM bags WHERE subject_id = ?`)
      .get(args.subjectId) as { id: string; revision: number; applied_entitlement_id: string | null } | undefined;
    if (!bag) {
      return { ok: false, code: "NOT_FOUND" };
    }
    if (bag.revision !== args.revision) {
      return { ok: false, code: "STALE_BAG" };
    }
    const row = database
      .prepare(
        `SELECT id, subject_id, campaign_id, claim_id, percent, status, claimed_at, expires_at, reservation_id, spent_at
         FROM entitlements WHERE id = ? AND subject_id = ?`,
      )
      .get(args.entitlementId, args.subjectId) as EntitlementRow | undefined;
    if (!row) {
      return { ok: false, code: "NOT_FOUND" };
    }
    const current = refreshExpiry(database, row);
    if (current.status === "expired") {
      return { ok: false, code: "EXPIRED" };
    }
    if (current.status === "spent" || current.status === "superseded") {
      return { ok: false, code: "SPENT" };
    }
    if (bag.applied_entitlement_id && bag.applied_entitlement_id !== args.entitlementId) {
      return { ok: false, code: "CONFLICT" };
    }
    if (eligibleSubtotal(args.subjectId) <= 0) {
      return { ok: false, code: "INELIGIBLE" };
    }
    database
      .prepare(`UPDATE bags SET applied_entitlement_id = ?, revision = revision + 1, updated_at = ? WHERE id = ?`)
      .run(args.entitlementId, nowIso(), bag.id);
    return { ok: true };
  });
}

export function reserveEntitlement(input: ReserveEntitlementInput): ReserveEntitlementResult {
  const digest = sha256Hex(
    JSON.stringify({
      subjectId: input.subjectId,
      entitlementId: input.entitlementId,
      bagRevision: input.bagRevision,
      checkoutRef: input.checkoutRef,
    }),
  );
  const existing = input.db
    .prepare(
      `SELECT id, request_digest, bag_revision FROM reservations WHERE subject_id = ? AND idempotency_key = ?`,
    )
    .get(input.subjectId, input.idempotencyKey) as
    | { id: string; request_digest: string; bag_revision: number }
    | undefined;
  if (existing) {
    if (existing.request_digest !== digest) {
      return { ok: false, code: "CONFLICT" };
    }
    return {
      ok: true,
      reservationId: existing.id,
      bagRevision: existing.bag_revision,
      duplicate: true,
    };
  }

  const bag = input.db
    .prepare(`SELECT revision FROM bags WHERE subject_id = ?`)
    .get(input.subjectId) as { revision: number } | undefined;
  if (!bag || bag.revision !== input.bagRevision) {
    return { ok: false, code: "STALE_BAG" };
  }

  const row = input.db
    .prepare(
      `SELECT id, subject_id, campaign_id, claim_id, percent, status, claimed_at, expires_at, reservation_id, spent_at
       FROM entitlements WHERE id = ? AND subject_id = ?`,
    )
    .get(input.entitlementId, input.subjectId) as EntitlementRow | undefined;
  if (!row) {
    return { ok: false, code: "NOT_FOUND" };
  }
  const current = refreshExpiry(input.db, row);
  if (current.status === "expired") {
    return { ok: false, code: "EXPIRED" };
  }
  if (current.status === "spent" || current.status === "superseded") {
    return { ok: false, code: "SPENT" };
  }
  if (current.status === "reserved" && current.reservation_id) {
    return { ok: false, code: "CONFLICT" };
  }
  if (eligibleSubtotal(input.subjectId) <= 0) {
    return { ok: false, code: "INELIGIBLE" };
  }

  const reservationId = randomId("rsv");
  input.db
    .prepare(
      `INSERT INTO reservations
        (id, entitlement_id, subject_id, bag_revision, checkout_ref, idempotency_key, request_digest, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?)`,
    )
    .run(
      reservationId,
      input.entitlementId,
      input.subjectId,
      input.bagRevision,
      input.checkoutRef,
      input.idempotencyKey,
      digest,
      nowIso(),
    );
  input.db
    .prepare(`UPDATE entitlements SET status = 'reserved', reservation_id = ? WHERE id = ?`)
    .run(reservationId, input.entitlementId);
  input.db
    .prepare(
      `INSERT INTO ledger (event_key, subject_id, entitlement_id, order_ref, delta, reason, created_at)
       VALUES (?, ?, ?, NULL, 0, 'reserve', ?)`,
    )
    .run(`reserve:${reservationId}`, input.subjectId, input.entitlementId, nowIso());
  return { ok: true, reservationId, bagRevision: input.bagRevision, duplicate: false };
}

export function spendEntitlementOnce(input: SpendEntitlementOnceInput): SpendEntitlementOnceResult {
  const eventKey = `spend:${input.entitlementId}:${input.orderRef}`;
  const existing = input.db
    .prepare(`SELECT event_key FROM ledger WHERE event_key = ?`)
    .get(eventKey) as { event_key: string } | undefined;
  if (existing) {
    return { ok: true, ledgerEventKey: existing.event_key, duplicate: true };
  }

  const reservation = input.db
    .prepare(
      `SELECT id, entitlement_id, subject_id, checkout_ref, status FROM reservations WHERE id = ?`,
    )
    .get(input.reservationId) as
    | { id: string; entitlement_id: string; subject_id: string; checkout_ref: string; status: string }
    | undefined;
  if (
    !reservation ||
    reservation.subject_id !== input.subjectId ||
    reservation.entitlement_id !== input.entitlementId ||
    reservation.checkout_ref !== input.checkoutRef
  ) {
    return { ok: false, code: "NO_RESERVATION" };
  }

  const row = input.db
    .prepare(
      `SELECT id, subject_id, campaign_id, claim_id, percent, status, claimed_at, expires_at, reservation_id, spent_at
       FROM entitlements WHERE id = ? AND subject_id = ?`,
    )
    .get(input.entitlementId, input.subjectId) as EntitlementRow | undefined;
  if (!row) {
    return { ok: false, code: "NOT_FOUND" };
  }
  const current = refreshExpiry(input.db, row);
  if (current.status === "expired") {
    return { ok: false, code: "EXPIRED" };
  }
  if (current.status === "spent") {
    return { ok: false, code: "SPENT" };
  }
  if (current.reservation_id !== input.reservationId) {
    return { ok: false, code: "CONFLICT" };
  }

  const spentAt = nowIso();
  input.db
    .prepare(`UPDATE entitlements SET status = 'spent', spent_at = ? WHERE id = ?`)
    .run(spentAt, input.entitlementId);
  input.db.prepare(`UPDATE reservations SET status = 'spent' WHERE id = ?`).run(input.reservationId);
  input.db
    .prepare(`UPDATE bags SET applied_entitlement_id = NULL, revision = revision + 1, updated_at = ? WHERE subject_id = ?`)
    .run(spentAt, input.subjectId);
  input.db
    .prepare(
      `INSERT INTO ledger (event_key, subject_id, entitlement_id, order_ref, delta, reason, created_at)
       VALUES (?, ?, ?, ?, -1, 'spend', ?)`,
    )
    .run(eventKey, input.subjectId, input.entitlementId, input.orderRef, spentAt);
  return { ok: true, ledgerEventKey: eventKey, duplicate: false };
}

export function releaseReservation(
  input: ReleaseReservationInput,
): { ok: true } | { ok: false; code: "NOT_FOUND" | "SPENT" | "CONFLICT" } {
  const reservation = input.db
    .prepare(`SELECT id, entitlement_id, subject_id, checkout_ref, status FROM reservations WHERE id = ?`)
    .get(input.reservationId) as
    | { id: string; entitlement_id: string; subject_id: string; checkout_ref: string; status: string }
    | undefined;
  if (!reservation || reservation.subject_id !== input.subjectId) {
    return { ok: false, code: "NOT_FOUND" };
  }
  if (reservation.checkout_ref !== input.checkoutRef) {
    return { ok: false, code: "CONFLICT" };
  }
  if (reservation.status === "spent") {
    return { ok: false, code: "SPENT" };
  }
  if (reservation.status === "released") {
    return { ok: true };
  }
  input.db.prepare(`UPDATE reservations SET status = 'released' WHERE id = ?`).run(input.reservationId);
  input.db
    .prepare(
      `UPDATE entitlements SET status = 'available', reservation_id = NULL WHERE id = ? AND status = 'reserved'`,
    )
    .run(reservation.entitlement_id);
  input.db
    .prepare(
      `INSERT OR IGNORE INTO ledger (event_key, subject_id, entitlement_id, order_ref, delta, reason, created_at)
       VALUES (?, ?, ?, NULL, 0, ?, ?)`,
    )
    .run(`release:${input.reservationId}`, input.subjectId, reservation.entitlement_id, input.reason, nowIso());
  return { ok: true };
}

export function recordMockRedemption(args: {
  subjectId: string;
  entitlementId: string;
  bagRevision: number;
  checkoutRef: string;
}): MockRedemptionResult {
  return withLocalTransaction((database) => {
    const reserved = reserveEntitlement({
      db: database,
      subjectId: args.subjectId,
      entitlementId: args.entitlementId,
      bagRevision: args.bagRevision,
      checkoutRef: args.checkoutRef,
      idempotencyKey: `mock:${args.checkoutRef}`,
    });
    if (!reserved.ok) {
      return reserved;
    }
    const spent = spendEntitlementOnce({
      db: database,
      subjectId: args.subjectId,
      entitlementId: args.entitlementId,
      reservationId: reserved.reservationId,
      checkoutRef: args.checkoutRef,
      orderRef: `mock-order:${args.checkoutRef}`,
      idempotencyKey: `mock-spend:${args.checkoutRef}`,
    });
    if (!spent.ok) {
      return spent;
    }
    return { ok: true, reservationId: reserved.reservationId, ledgerEventKey: spent.ledgerEventKey };
  });
}

export function issueClaim(args: {
  subjectId: string;
  runId: string;
  percent: RewardPercent;
  distanceMm: number;
  expiresAt: string;
}): { claimId: string; entitlementId: string; percent: RewardPercent; expiresAt: string } {
  return withLocalTransaction((database) => {
    const existing = database
      .prepare(`SELECT id FROM claims WHERE run_id = ?`)
      .get(args.runId) as { id: string } | undefined;
    if (existing) {
      const entitlement = database
        .prepare(`SELECT id, percent, expires_at FROM entitlements WHERE claim_id = ?`)
        .get(existing.id) as { id: string; percent: number; expires_at: string };
      return {
        claimId: existing.id,
        entitlementId: entitlement.id,
        percent: asPercent(entitlement.percent),
        expiresAt: entitlement.expires_at,
      };
    }

    const best = getBestReward(args.subjectId);
    const claimId = randomId("clm");
    const entitlementId = randomId("ent");
    const claimedAt = nowIso();
    database
      .prepare(
        `INSERT INTO claims (id, run_id, subject_id, percent, distance_mm, claimed_at, expires_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(claimId, args.runId, args.subjectId, args.percent, args.distanceMm, claimedAt, args.expiresAt);

    if (best && best.percent >= args.percent && (best.status === "available" || best.status === "reserved")) {
      database
        .prepare(
          `INSERT INTO entitlements
            (id, subject_id, campaign_id, claim_id, percent, status, claimed_at, expires_at, reservation_id, spent_at)
           VALUES (?, ?, ?, ?, ?, 'superseded', ?, ?, NULL, NULL)`,
        )
        .run(entitlementId, args.subjectId, CAMPAIGN_ID, claimId, args.percent, claimedAt, args.expiresAt);
      return {
        claimId,
        entitlementId: best.entitlementId,
        percent: best.percent,
        expiresAt: best.expiresAt,
      };
    }

    if (best && best.status === "available") {
      database
        .prepare(`UPDATE entitlements SET status = 'superseded' WHERE id = ?`)
        .run(best.entitlementId);
    }

    database
      .prepare(
        `INSERT INTO entitlements
          (id, subject_id, campaign_id, claim_id, percent, status, claimed_at, expires_at, reservation_id, spent_at)
         VALUES (?, ?, ?, ?, ?, 'available', ?, ?, NULL, NULL)`,
      )
      .run(entitlementId, args.subjectId, CAMPAIGN_ID, claimId, args.percent, claimedAt, args.expiresAt);
    database
      .prepare(
        `INSERT INTO ledger (event_key, subject_id, entitlement_id, order_ref, delta, reason, created_at)
         VALUES (?, ?, ?, NULL, 1, 'claim', ?)`,
      )
      .run(`claim:${claimId}`, args.subjectId, entitlementId, claimedAt);
    return { claimId, entitlementId, percent: args.percent, expiresAt: args.expiresAt };
  });
}
