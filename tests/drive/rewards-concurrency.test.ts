import { spawn } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { getLocalDb, resetLocalDbForTests } from "@/server/adapters/local/db";
import { addBagLine, getBagForSubject } from "@/server/services/bag";
import { getVariantBySku } from "@/server/services/catalogue";
import { getOrCreateSubjectFromGuestCookie } from "@/server/services/subject";
import { getBestReward, issueClaim } from "@/server/rewards/entitlements";
import { bundleRewardWorker } from "./bundle";

type WorkerReply = {
  ok: boolean;
  command?: string;
  error?: string;
  result?: {
    ok?: boolean;
    entitlementId?: string;
    reservationId?: string;
    duplicate?: boolean;
    code?: string;
    ledgerEventKey?: string;
  };
};

const previousSqlite = process.env.TORQ_SQLITE_PATH;
const previousMode = process.env.APP_MODE;
let workerFile = "";
let sqlitePath = "";

function insertFinishedRun(subjectId: string, runId: string, highWaterMm: number): void {
  getLocalDb()
    .prepare(
      `INSERT INTO runs (
        id, subject_id, seed, sim_version, campaign_version, nonce_digest, mode,
        state, verified_tick, high_water_mm, crashed, last_steer, last_brake,
        lease_expires_at, created_at, finished_at
      ) VALUES (?, ?, 7, 'torq-sim-1', 'campaign-1', 'nonce', 'drive',
        'finished', 600, ?, 1, 0, 0, ?, ?, ?)`,
    )
    .run(
      runId,
      subjectId,
      highWaterMm,
      "2026-12-25T00:00:00.000Z",
      "2026-12-24T14:00:00.000Z",
      "2026-12-24T14:10:00.000Z",
    );
}

function runWorker(command: string, env: Record<string, string>): Promise<WorkerReply> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [workerFile, command], {
      env: {
        ...process.env,
        APP_MODE: "test",
        TORQ_SQLITE_PATH: sqlitePath,
        ...env,
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => {
      stdout += String(chunk);
    });
    child.stderr.on("data", (chunk) => {
      stderr += String(chunk);
    });
    child.on("error", reject);
    child.on("close", (code) => {
      const line = stdout.trim().split("\n").filter(Boolean).at(-1);
      if (!line) {
        reject(new Error(`worker ${command} exit ${code}: ${stderr || stdout}`));
        return;
      }
      resolve(JSON.parse(line) as WorkerReply);
    });
  });
}

beforeEach(async () => {
  process.env.APP_MODE = "test";
  sqlitePath = join(mkdtempSync(join(tmpdir(), "torq-drive-rewards-")), "torq.sqlite");
  process.env.TORQ_SQLITE_PATH = sqlitePath;
  resetLocalDbForTests();
  if (!workerFile) {
    workerFile = (await bundleRewardWorker()).file;
  }
}, 60_000);

afterEach(() => {
  resetLocalDbForTests();
  if (previousSqlite === undefined) delete process.env.TORQ_SQLITE_PATH;
  else process.env.TORQ_SQLITE_PATH = previousSqlite;
  if (previousMode === undefined) delete process.env.APP_MODE;
  else process.env.APP_MODE = previousMode;
});

describe("concurrent local claim reserve spend", () => {
  it("lets only one concurrent claim win for the same finished run", async () => {
    const guest = getOrCreateSubjectFromGuestCookie(undefined);
    insertFinishedRun(guest.subject.id, "run_drive_claim_race", 3_000_000);
    resetLocalDbForTests();

    const replies = await Promise.all(
      Array.from({ length: 8 }, () =>
        runWorker("claim", {
          TORQ_SUBJECT_ID: guest.subject.id,
          TORQ_RUN_ID: "run_drive_claim_race",
        }),
      ),
    );

    resetLocalDbForTests();
    process.env.TORQ_SQLITE_PATH = sqlitePath;
    const claims = getLocalDb().prepare(`SELECT id FROM claims WHERE run_id = ?`).all("run_drive_claim_race") as Array<{
      id: string;
    }>;
    const entitlements = getLocalDb()
      .prepare(`SELECT id, status, percent FROM entitlements WHERE subject_id = ?`)
      .all(guest.subject.id) as Array<{ id: string; status: string; percent: number }>;
    const successes = replies.filter((reply) => reply.ok && reply.result?.ok);
    const entitlementIds = new Set(
      successes.map((reply) => reply.result?.entitlementId).filter((value): value is string => Boolean(value)),
    );

    console.log(
      `TORQ_REWARD_CLAIM_RACE ${JSON.stringify({
        replies,
        claimRows: claims.length,
        entitlements,
      })}`,
    );

    expect(claims).toHaveLength(1);
    expect(entitlements.filter((row) => row.status === "available")).toHaveLength(1);
    expect(successes.length).toBeGreaterThan(0);
    expect(entitlementIds.size).toBe(1);
  }, 60_000);

  it("serializes concurrent reserve and spend to one ledger spend", async () => {
    const guest = getOrCreateSubjectFromGuestCookie(undefined);
    const variant = getVariantBySku("TORQ-FT-SAGE-M");
    expect(variant).toBeTruthy();
    const added = addBagLine({
      subjectId: guest.subject.id,
      variantId: variant!.variantId,
      quantity: 1,
    });
    expect(added.ok).toBe(true);
    insertFinishedRun(guest.subject.id, "run_drive_reserve_race", 3_000_000);
    const claim = issueClaim({
      subjectId: guest.subject.id,
      runId: "run_drive_reserve_race",
      percent: 15,
      distanceMm: 3_000_000,
      expiresAt: new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString(),
    });
    const bag = getBagForSubject(guest.subject.id);
    resetLocalDbForTests();

    const reserveReplies = await Promise.all(
      Array.from({ length: 6 }, (_, index) =>
        runWorker("reserve", {
          TORQ_SUBJECT_ID: guest.subject.id,
          TORQ_ENTITLEMENT_ID: claim.entitlementId,
          TORQ_BAG_REVISION: String(bag.revision),
          TORQ_CHECKOUT_REF: `chk_race_${index}`,
          TORQ_IDEMPOTENCY_KEY: `idem_race_${index}`,
        }),
      ),
    );

    const reserved = reserveReplies.filter((reply) => reply.ok && reply.result?.ok && reply.result.reservationId);
    console.log(`TORQ_REWARD_RESERVE_RACE ${JSON.stringify({ reserveReplies, reserved: reserved.length })}`);
    expect(reserved).toHaveLength(1);
    const winner = reserved[0]?.result;
    expect(winner?.reservationId).toBeTruthy();

    const winnerReply = reserveReplies.find((reply) => reply.result?.reservationId === winner?.reservationId);
    const winnerIndex = reserveReplies.indexOf(winnerReply!);
    const checkoutRef = `chk_race_${winnerIndex}`;

    const spendReplies = await Promise.all(
      Array.from({ length: 6 }, (_, index) =>
        runWorker("spend", {
          TORQ_SUBJECT_ID: guest.subject.id,
          TORQ_ENTITLEMENT_ID: claim.entitlementId,
          TORQ_RESERVATION_ID: winner!.reservationId!,
          TORQ_CHECKOUT_REF: checkoutRef,
          TORQ_ORDER_REF: "ord_race_once",
          TORQ_IDEMPOTENCY_KEY: `idem_spend_${index}`,
        }),
      ),
    );

    resetLocalDbForTests();
    process.env.TORQ_SQLITE_PATH = sqlitePath;
    const entitlement = getBestReward(guest.subject.id);
    const spendRows = getLocalDb()
      .prepare(`SELECT event_key FROM ledger WHERE entitlement_id = ? AND reason = 'spend'`)
      .all(claim.entitlementId) as Array<{ event_key: string }>;
    const reservationRows = getLocalDb()
      .prepare(`SELECT id, status FROM reservations WHERE entitlement_id = ?`)
      .all(claim.entitlementId) as Array<{ id: string; status: string }>;
    const spendSuccess = spendReplies.filter((reply) => reply.ok && reply.result?.ok);

    console.log(
      `TORQ_REWARD_SPEND_RACE ${JSON.stringify({
        spendReplies,
        spendRows,
        reservationRows,
        entitlement,
      })}`,
    );

    expect(spendSuccess.length).toBeGreaterThan(0);
    expect(spendRows).toHaveLength(1);
    expect(reservationRows.filter((row) => row.status === "spent")).toHaveLength(1);
    expect(entitlement).toBeNull();
  }, 60_000);

  it("returns the original reservation for duplicate concurrent idempotency keys", async () => {
    const guest = getOrCreateSubjectFromGuestCookie(undefined);
    const variant = getVariantBySku("TORQ-FT-SAGE-M");
    addBagLine({
      subjectId: guest.subject.id,
      variantId: variant!.variantId,
      quantity: 1,
    });
    insertFinishedRun(guest.subject.id, "run_drive_idem_race", 1_500_000);
    const claim = issueClaim({
      subjectId: guest.subject.id,
      runId: "run_drive_idem_race",
      percent: 10,
      distanceMm: 1_500_000,
      expiresAt: new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString(),
    });
    const bag = getBagForSubject(guest.subject.id);
    resetLocalDbForTests();

    const replies = await Promise.all(
      Array.from({ length: 5 }, () =>
        runWorker("reserve", {
          TORQ_SUBJECT_ID: guest.subject.id,
          TORQ_ENTITLEMENT_ID: claim.entitlementId,
          TORQ_BAG_REVISION: String(bag.revision),
          TORQ_CHECKOUT_REF: "chk_idem",
          TORQ_IDEMPOTENCY_KEY: "idem_same",
        }),
      ),
    );

    const ok = replies.filter((reply) => reply.ok && reply.result?.ok);
    const ids = new Set(ok.map((reply) => reply.result?.reservationId));
    console.log(`TORQ_REWARD_IDEM_RACE ${JSON.stringify({ replies, unique: [...ids] })}`);
    expect(ok.length).toBe(5);
    expect(ids.size).toBe(1);
  }, 60_000);
});
