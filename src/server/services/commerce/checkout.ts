import type { DatabaseSync } from "node:sqlite";
import type { Bag, Subject } from "@/contracts/checkout";
import { CommerceError } from "./errors";
import { nowIso, opaqueId, requestDigest } from "./ids";
import { gbp } from "./money";
import type { CommercePorts, CommerceRuntime } from "./ports";
import { assertCommerceProviderGate } from "./provider-gate";
import { validateBagForCheckout, type ValidatedBag } from "./validate";

export type CheckoutReview = {
  bag: Bag;
  guestPresent: true;
  mock: true;
  paymentTaken: false;
};

export type CheckoutStartResult = {
  checkoutRef: string;
  redirectTo: string;
  status: CheckoutSessionStatus;
  total: { amountMinor: number; currency: "GBP" };
};

export type CheckoutSessionStatus =
  | "pending"
  | "reserved"
  | "delayed"
  | "paid"
  | "cancelled"
  | "expired"
  | "abandoned";

export type CheckoutStatusView = {
  checkoutRef: string;
  status: CheckoutSessionStatus;
  paid: boolean;
  paymentTaken: false;
  mock: true;
  total: { amountMinor: number; currency: "GBP" };
  orderRef: string | null;
  message: string;
};

type SessionRow = {
  ref: string;
  subject_id: string;
  bag_id: string;
  bag_revision: number;
  status: CheckoutSessionStatus;
  entitlement_id: string | null;
  reservation_id: string | null;
  percent: number | null;
  subtotal_minor: number;
  discount_minor: number;
  total_minor: number;
  currency: string;
  idempotency_key: string;
  request_digest: string;
  snapshot_json: string;
  created_at: string;
  updated_at: string;
  paid_at: string | null;
  cancelled_at: string | null;
};

const ACTIVE_STATUSES = ["pending", "reserved", "delayed"] as const;

export function requireExistingGuest(
  ports: CommercePorts,
  cookieValue: string | undefined,
): Subject {
  const subject = ports.lookupSubjectByGuestCookie(cookieValue);
  if (!subject) {
    throw new CommerceError(
      "UNAUTHENTICATED",
      "Open the shop or bag in this browser before checkout.",
    );
  }
  return subject;
}

export function getCheckoutReview(
  runtime: CommerceRuntime,
  cookieValue: string | undefined,
): CheckoutReview {
  assertCommerceProviderGate();
  const subject = requireExistingGuest(runtime.ports, cookieValue);
  return {
    bag: runtime.ports.getBagForSubject(subject.id),
    guestPresent: true,
    mock: true,
    paymentTaken: false,
  };
}

export function startCheckout(
  runtime: CommerceRuntime,
  args: {
    cookieValue: string | undefined;
    revision: number;
    idempotencyKey: string;
  },
): CheckoutStartResult {
  assertCommerceProviderGate();
  const subject = requireExistingGuest(runtime.ports, args.cookieValue);
  const digest = requestDigest({ revision: args.revision });

  return runtime.withTransaction((db) => {
    const existing = db
      .prepare(
        `SELECT * FROM checkout_sessions
         WHERE subject_id = ? AND idempotency_key = ?`,
      )
      .get(subject.id, args.idempotencyKey) as SessionRow | undefined;
    if (existing) {
      if (existing.request_digest !== digest) {
        throw new CommerceError(
          "CONFLICT",
          "This Idempotency-Key was already used with a different request.",
        );
      }
      return startResult(existing);
    }

    const validated = validateBagForCheckout(
      runtime.ports,
      subject.id,
      args.revision,
      runtime.now(),
    );

    const active = db
      .prepare(
        `SELECT ref FROM checkout_sessions
         WHERE subject_id = ? AND status IN ('pending', 'reserved', 'delayed')`,
      )
      .get(subject.id) as { ref: string } | undefined;
    if (active) {
      throw new CommerceError(
        "CONFLICT",
        "A checkout is already in progress for this bag.",
      );
    }

    if (validated.entitlementId && !runtime.ports.reserveEntitlement) {
      throw new CommerceError(
        "SETTLEMENT_UNAVAILABLE",
        "Reward reservation is unavailable. Checkout stays closed.",
      );
    }

    const ref = opaqueId("chk");
    const created = nowIso(runtime.now());
    let reservationId: string | null = null;
    let status: CheckoutSessionStatus = "pending";

    if (validated.entitlementId && runtime.ports.reserveEntitlement) {
      const reserved = runtime.ports.reserveEntitlement({
        db,
        subjectId: subject.id,
        entitlementId: validated.entitlementId,
        bagRevision: validated.bag.revision,
        checkoutRef: ref,
        idempotencyKey: args.idempotencyKey,
      });
      if (!reserved.ok) {
        throw mapReserveError(reserved.code);
      }
      reservationId = reserved.reservationId;
      status = "reserved";
    }

    db.prepare(
      `INSERT INTO checkout_sessions (
        ref, subject_id, bag_id, bag_revision, status, entitlement_id,
        reservation_id, percent, subtotal_minor, discount_minor, total_minor,
        currency, idempotency_key, request_digest, snapshot_json,
        created_at, updated_at, paid_at, cancelled_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'GBP', ?, ?, ?, ?, ?, NULL, NULL)`,
    ).run(
      ref,
      subject.id,
      validated.bag.id,
      validated.bag.revision,
      status,
      validated.entitlementId,
      reservationId,
      validated.percent,
      validated.subtotalMinor,
      validated.discountMinor,
      validated.totalMinor,
      args.idempotencyKey,
      digest,
      JSON.stringify(snapshotFrom(validated)),
      created,
      created,
    );

    const row = readSession(db, ref);
    if (!row) {
      throw new CommerceError("UNAVAILABLE", "Checkout could not be stored.");
    }
    return startResult(row);
  });
}

export function getCheckoutStatus(
  runtime: CommerceRuntime,
  args: { cookieValue: string | undefined; checkoutRef: string },
): CheckoutStatusView {
  assertCommerceProviderGate();
  const subject = requireExistingGuest(runtime.ports, args.cookieValue);
  const row = readSession(runtime.db, args.checkoutRef);
  if (!row || row.subject_id !== subject.id) {
    throw new CommerceError("NOT_FOUND", "Checkout not found.");
  }
  const order = runtime.db
    .prepare(`SELECT order_ref FROM orders WHERE checkout_ref = ?`)
    .get(row.ref) as { order_ref: string } | undefined;
  return {
    checkoutRef: row.ref,
    status: row.status,
    paid: row.status === "paid",
    paymentTaken: false,
    mock: true,
    total: gbp(row.total_minor),
    orderRef: order?.order_ref ?? null,
    message: statusMessage(row.status),
  };
}

export function readSession(
  db: DatabaseSync,
  ref: string,
): SessionRow | undefined {
  return db
    .prepare(`SELECT * FROM checkout_sessions WHERE ref = ?`)
    .get(ref) as SessionRow | undefined;
}

export function parseSnapshot(row: SessionRow): ValidatedBagSnapshot {
  return JSON.parse(row.snapshot_json) as ValidatedBagSnapshot;
}

export type ValidatedBagSnapshot = {
  lines: ValidatedBag["lines"];
  entitlementId: string | null;
  percent: number | null;
};

function snapshotFrom(validated: ValidatedBag): ValidatedBagSnapshot {
  return {
    lines: validated.lines,
    entitlementId: validated.entitlementId,
    percent: validated.percent,
  };
}

function startResult(row: SessionRow): CheckoutStartResult {
  return {
    checkoutRef: row.ref,
    redirectTo: `/checkout/return?ref=${encodeURIComponent(row.ref)}`,
    status: row.status,
    total: gbp(row.total_minor),
  };
}

function statusMessage(status: CheckoutSessionStatus): string {
  switch (status) {
    case "paid":
      return "Local mock checkout completed. No payment was taken.";
    case "cancelled":
      return "Checkout was cancelled. The bag is unchanged.";
    case "expired":
      return "Checkout timed out. The bag is unchanged.";
    case "abandoned":
      return "Checkout was abandoned. The bag is unchanged.";
    case "delayed":
      return "Mock payment is still pending. This is not a completed order.";
    default:
      return "Mock checkout is waiting for a local server confirmation.";
  }
}

function mapReserveError(
  code: "NOT_FOUND" | "EXPIRED" | "SPENT" | "CONFLICT" | "STALE_BAG" | "INELIGIBLE",
): CommerceError {
  switch (code) {
    case "STALE_BAG":
      return new CommerceError(
        "STALE_BAG",
        "The bag changed. Review the latest contents before checkout.",
      );
    case "EXPIRED":
      return new CommerceError("EXPIRED_REWARD", "The applied reward has expired.");
    case "INELIGIBLE":
      return new CommerceError(
        "INELIGIBLE",
        "The applied reward cannot be reserved for this bag.",
      );
    case "SPENT":
    case "CONFLICT":
      return new CommerceError(
        "CONFLICT",
        "The reward is already reserved or spent.",
      );
    case "NOT_FOUND":
      return new CommerceError("NOT_FOUND", "Checkout not found.");
  }
}

export { ACTIVE_STATUSES };
export type { SessionRow };
