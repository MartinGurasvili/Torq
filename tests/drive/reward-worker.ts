import { getLocalDb, withLocalTransaction } from "../../src/server/adapters/local/db";
import { claimRun } from "../../src/server/services/runs";
import {
  reserveEntitlement,
  spendEntitlementOnce,
} from "../../src/server/rewards/entitlements";

type WorkerResult = Record<string, unknown>;

function write(result: WorkerResult): void {
  process.stdout.write(`${JSON.stringify(result)}\n`);
}

function required(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`missing ${name}`);
  }
  return value;
}

function sleepMs(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function openDb(): void {
  let lastError: unknown;
  for (let attempt = 0; attempt < 50; attempt += 1) {
    try {
      getLocalDb().exec("PRAGMA busy_timeout = 5000;");
      return;
    } catch (error) {
      lastError = error;
      if (!String(error).includes("locked")) {
        throw error;
      }
      sleepMs(20 + attempt * 10);
    }
  }
  throw lastError;
}

function main(): void {
  const command = process.argv[2];
  openDb();

  if (command === "claim") {
    try {
      const result = claimRun({
        subjectId: required("TORQ_SUBJECT_ID"),
        runId: required("TORQ_RUN_ID"),
      });
      write({ ok: true, command, result });
    } catch (error) {
      write({ ok: false, command, error: String(error) });
    }
    return;
  }

  if (command === "reserve") {
    try {
      const result = withLocalTransaction((database) =>
        reserveEntitlement({
          db: database,
          subjectId: required("TORQ_SUBJECT_ID"),
          entitlementId: required("TORQ_ENTITLEMENT_ID"),
          bagRevision: Number(required("TORQ_BAG_REVISION")),
          checkoutRef: required("TORQ_CHECKOUT_REF"),
          idempotencyKey: required("TORQ_IDEMPOTENCY_KEY"),
        }),
      );
      write({ ok: true, command, result });
    } catch (error) {
      write({ ok: false, command, error: String(error) });
    }
    return;
  }

  if (command === "spend") {
    try {
      const result = withLocalTransaction((database) =>
        spendEntitlementOnce({
          db: database,
          subjectId: required("TORQ_SUBJECT_ID"),
          entitlementId: required("TORQ_ENTITLEMENT_ID"),
          reservationId: required("TORQ_RESERVATION_ID"),
          checkoutRef: required("TORQ_CHECKOUT_REF"),
          orderRef: required("TORQ_ORDER_REF"),
          idempotencyKey: required("TORQ_IDEMPOTENCY_KEY"),
        }),
      );
      write({ ok: true, command, result });
    } catch (error) {
      write({ ok: false, command, error: String(error) });
    }
    return;
  }

  write({ ok: false, error: `unknown command ${command ?? ""}` });
}

main();
