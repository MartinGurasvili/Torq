import { randomInt } from "node:crypto";
import type { ReplayChunk, SimModule, SimState, WorldView } from "@/contracts/sim";
import { CHECKPOINT_MM, PASS_VARIATIONS, passSeed, ROLL_IN_LIMIT_MM, PATH_BUILD, SIM_VERSION } from "@/game/definitions";
import { getLocalDb, withLocalTransaction } from "@/server/adapters/local/db";
import { addHoursIso, nowIso, randomId, randomToken, sha256Hex } from "@/server/ids";
import {
  CAMPAIGN_VERSION,
  percentForDistanceMm,
  REWARD_TTL_HOURS,
  ROUTE_BOOK_STAGES,
  routeBookDistanceMm,
} from "@/server/rewards/campaign";
import { issueClaim } from "@/server/rewards/entitlements";
import { loadSimModule } from "@/server/services/sim-loader";

const START_LIMIT = 10;
const CLAIM_LIMIT = 5;
const WINDOW_MS = 10 * 60 * 1000;
const LEASE_MS = 15 * 60 * 1000;

export const SIM_VERSION_MISMATCH = "SIM_VERSION_MISMATCH";
export const FRESH_RUN_MESSAGE =
  "This run used an older drive simulation. Start a fresh run.";

export type RunMode = "drive" | "practice" | "route-book";

type RunRow = {
  id: string;
  subject_id: string;
  seed: number;
  sim_version: string;
  campaign_version: string;
  nonce_digest: string;
  mode: RunMode;
  state: string;
  verified_tick: number;
  high_water_mm: number;
  crashed: number;
  crash_tick: number | null;
  last_steer: number;
  last_brake: number;
  sim_state_json: string | null;
  lease_expires_at: string;
  created_at: string;
  finished_at: string | null;
};

function countRecent(subjectId: string, kind: string): number {
  const since = new Date(Date.now() - WINDOW_MS).toISOString();
  const row = getLocalDb()
    .prepare(`SELECT COUNT(*) AS n FROM rate_events WHERE subject_id = ? AND kind = ? AND created_at >= ?`)
    .get(subjectId, kind, since) as { n: number };
  return row.n;
}

function recordRate(subjectId: string, kind: string): void {
  getLocalDb()
    .prepare(`INSERT INTO rate_events (id, subject_id, kind, created_at) VALUES (?, ?, ?, ?)`)
    .run(randomId("rate"), subjectId, kind, nowIso());
}

function getRun(runId: string): RunRow | null {
  return (
    (getLocalDb()
      .prepare(
        `SELECT id, subject_id, seed, sim_version, campaign_version, nonce_digest, mode, state,
                verified_tick, high_water_mm, crashed, crash_tick, last_steer, last_brake,
                sim_state_json, lease_expires_at, created_at, finished_at
         FROM runs WHERE id = ?`,
      )
      .get(runId) as RunRow | undefined) ?? null
  );
}

function usesAuthoritySim(mode: RunMode): boolean {
  return mode === "drive" || mode === "practice";
}

function abandonStaleSimRun(run: RunRow): boolean {
  if (!usesAuthoritySim(run.mode)) {
    return false;
  }
  const stored = storedSimVersion(run);
  const storedBuild = storedPathBuild(run);
  const stale =
    run.sim_version !== SIM_VERSION ||
    (stored !== null && stored !== SIM_VERSION) ||
    storedBuild !== PATH_BUILD;
  if (!stale) {
    return false;
  }
  if (run.state === "finished") {
    return false;
  }
  if (run.state !== "abandoned") {
    getLocalDb()
      .prepare(
        `UPDATE runs SET state = 'abandoned', finished_at = COALESCE(finished_at, ?)
         WHERE id = ? AND state != 'finished'`,
      )
      .run(nowIso(), run.id);
    run.state = "abandoned";
  }
  return true;
}

function storedSimVersion(run: RunRow): string | null {
  if (!run.sim_state_json) return null;
  try {
    const parsed = JSON.parse(run.sim_state_json) as { simVersion?: unknown };
    return typeof parsed.simVersion === "string" ? parsed.simVersion : null;
  } catch {
    return null;
  }
}

function storedPathBuild(run: RunRow): string | null {
  if (!run.sim_state_json) return null;
  try {
    const parsed = JSON.parse(run.sim_state_json) as { pathBuild?: unknown };
    return typeof parsed.pathBuild === "string" ? parsed.pathBuild : null;
  } catch {
    return null;
  }
}

export async function startRun(args: {
  restartOf?: string;
  startMm?: number;
  subjectId: string;
  mode: RunMode;
}): Promise<
  | {
      ok: true;
      run: {
        id: string;
        seed: number;
        startMm: number;
        restartGrade: number | null;
        simVersion: string;
        campaignVersion: string;
        mode: RunMode;
        nonce: string;
        leaseExpiresAt: string;
        stage: ReturnType<typeof issueFirstStage> | null;
      };
    }
  | { ok: false; code: "RATE_LIMITED" | "SIM_UNAVAILABLE" | "CONFLICT" }
> {
  const startMm = args.startMm ?? 0;
  if (!Number.isInteger(startMm) || startMm < 0 || startMm > ROLL_IN_LIMIT_MM ||
      (startMm && (args.mode !== "drive" || args.restartOf))) {
    return { ok: false, code: "CONFLICT" };
  }
  if (countRecent(args.subjectId, "start") >= START_LIMIT) {
    return { ok: false, code: "RATE_LIMITED" };
  }
  const sim = await loadSimModule();
  if (args.mode !== "route-book" && !sim) {
    return { ok: false, code: "SIM_UNAVAILABLE" };
  }
  // Never accept a client-selected seed, and validate before abandoning any live run.
  const previous = args.restartOf ? getRun(args.restartOf) : null;
  if (args.restartOf && (!previous || previous.subject_id !== args.subjectId ||
      previous.mode !== "drive" || args.mode !== "drive" || previous.state !== "finished" ||
      previous.sim_version !== SIM_VERSION || storedPathBuild(previous) !== PATH_BUILD)) {
    return { ok: false, code: "CONFLICT" };
  }
  const active = getLocalDb()
    .prepare(`SELECT id FROM runs WHERE subject_id = ? AND state IN ('active', 'paused')`)
    .get(args.subjectId) as { id: string } | undefined;
  if (active && args.mode !== "practice") {
    getLocalDb()
      .prepare(`UPDATE runs SET state = 'abandoned', finished_at = ? WHERE id = ?`)
      .run(nowIso(), active.id);
  }

  // Each drive gets its own variation of the surveyed pass, chosen here.
  const seed = args.mode === "drive" ? passSeed(randomInt(PASS_VARIATIONS)) : Math.floor(Math.random() * 0xffffffff) >>> 0;
  const restartGrade = previous && sim ? restartGradeAfter(previous, sim) : null;
  const nonce = randomToken(16);
  const simVersion = sim?.SIM_VERSION ?? "route-book-1";
  const id = randomId("run");
  const lease = new Date(Date.now() + LEASE_MS).toISOString();
  let simStateJson: string | null = null;
  let stationMm = startMm;
  if (sim && args.mode !== "route-book") {
    const state = sim.createInitialState({ seed, simVersion, startMm, restartGrade });
    stationMm = state.vehicle.sMm;
    simStateJson = JSON.stringify(state);
  }
  getLocalDb()
    .prepare(
      `INSERT INTO runs (
        id, subject_id, seed, sim_version, campaign_version, nonce_digest, mode, state,
        verified_tick, high_water_mm, crashed, crash_tick, last_steer, last_brake,
        sim_state_json, lease_expires_at, created_at, finished_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 'active', 0, 0, 0, NULL, 0, 0, ?, ?, ?, NULL)`,
    )
    .run(
      id,
      args.subjectId,
      seed,
      simVersion,
      CAMPAIGN_VERSION,
      sha256Hex(nonce),
      args.mode,
      simStateJson,
      lease,
      nowIso(),
    );
  recordRate(args.subjectId, "start");
  const stage = args.mode === "route-book" ? issueFirstStage(id) : null;
  return {
    ok: true,
    run: {
      id,
      seed,
      startMm: stationMm,
      restartGrade,
      simVersion,
      campaignVersion: CAMPAIGN_VERSION,
      mode: args.mode,
      nonce,
      leaseExpiresAt: lease,
      stage,
    },
  };
}

// Resume from the 5% checkpoint, one speed grade down, only when the verified
// replay reached it. The client never supplies either value.
function restartGradeAfter(previous: RunRow, sim: SimModule): number | null {
  if (previous.high_water_mm < CHECKPOINT_MM[0] || !previous.sim_state_json) return null;
  return Math.max(0, sim.speedGrade(JSON.parse(previous.sim_state_json) as SimState) - 1);
}

function issueFirstStage(runId: string) {
  const stage = ROUTE_BOOK_STAGES[0];
  getLocalDb()
    .prepare(
      `INSERT INTO stage_progress (run_id, stage_id, choice_id, issued_at, answered_at, safe, revision)
       VALUES (?, ?, NULL, ?, NULL, NULL, 1)`,
    )
    .run(runId, stage.id, nowIso());
  return publicStage(stage, 1);
}

function publicStage(
  stage: (typeof ROUTE_BOOK_STAGES)[number],
  revision: number,
) {
  return {
    id: stage.id,
    title: stage.title,
    prompt: stage.prompt,
    warning: stage.warning,
    choices: stage.choices.map((choice) => ({ id: choice.id, label: choice.label })),
    revision,
  };
}

export async function appendChunk(args: {
  subjectId: string;
  runId: string;
  seq: number;
  chunk: ReplayChunk;
}): Promise<
  | { ok: true; verifiedTick: number; highWaterMm: number; crashed: boolean; duplicate: boolean }
  | {
      ok: false;
      code: "NOT_FOUND" | "CONFLICT" | "INVALID" | "SIM_UNAVAILABLE" | "EXPIRED" | "SIM_VERSION_MISMATCH";
    }
> {
  const run = getRun(args.runId);
  if (!run || run.subject_id !== args.subjectId) {
    return { ok: false, code: "NOT_FOUND" };
  }
  if (run.mode === "route-book") {
    return { ok: false, code: "INVALID" };
  }
  if (abandonStaleSimRun(run)) {
    return { ok: false, code: "SIM_VERSION_MISMATCH" };
  }
  if (Date.parse(run.lease_expires_at) <= Date.now() || run.state === "finished" || run.state === "abandoned") {
    return { ok: false, code: "EXPIRED" };
  }
  const digest = sha256Hex(JSON.stringify(args.chunk));
  const existing = getLocalDb()
    .prepare(`SELECT digest, result_json FROM input_chunks WHERE run_id = ? AND seq = ?`)
    .get(args.runId, args.seq) as { digest: string; result_json: string } | undefined;
  if (existing) {
    if (existing.digest !== digest) {
      return { ok: false, code: "CONFLICT" };
    }
    const result = JSON.parse(existing.result_json) as {
      verifiedTick: number;
      highWaterMm: number;
      crashed: boolean;
    };
    return { ok: true, ...result, duplicate: true };
  }
  const last = getLocalDb()
    .prepare(`SELECT MAX(seq) AS seq FROM input_chunks WHERE run_id = ?`)
    .get(args.runId) as { seq: number | null };
  const expected = (last.seq ?? 0) + 1;
  if (args.seq !== expected) {
    return { ok: false, code: "INVALID" };
  }
  if (args.chunk.firstTick !== run.verified_tick) {
    return { ok: false, code: "INVALID" };
  }
  const sim = await loadSimModule();
  if (!sim || !run.sim_state_json) {
    return { ok: false, code: "SIM_UNAVAILABLE" };
  }
  if (run.sim_version !== sim.SIM_VERSION || storedSimVersion(run) !== sim.SIM_VERSION) {
    abandonStaleSimRun(run);
    return { ok: false, code: "SIM_VERSION_MISMATCH" };
  }
  if (storedPathBuild(run) !== PATH_BUILD) {
    abandonStaleSimRun(run);
    return { ok: false, code: "SIM_VERSION_MISMATCH" };
  }
  const world = sim.createWorld(run.seed, run.sim_version) as WorldView;
  const state = JSON.parse(run.sim_state_json) as SimState;
  if (state.simVersion !== run.sim_version || state.simVersion !== sim.SIM_VERSION) {
    abandonStaleSimRun(run);
    return { ok: false, code: "SIM_VERSION_MISMATCH" };
  }
  if (state.pathBuild !== PATH_BUILD) {
    abandonStaleSimRun(run);
    return { ok: false, code: "SIM_VERSION_MISMATCH" };
  }
  const replayed = sim.replayChunk(state, world, args.chunk);
  if (!replayed.result.ok) {
    return { ok: false, code: "INVALID" };
  }
  const payload = {
    verifiedTick: replayed.state.tick,
    highWaterMm: replayed.result.highWaterMm,
    crashed: replayed.result.crashed,
  };
  withLocalTransaction(() => {
    getLocalDb()
      .prepare(
        `INSERT INTO input_chunks (run_id, seq, digest, payload_json, result_json) VALUES (?, ?, ?, ?, ?)`,
      )
      .run(args.runId, args.seq, digest, JSON.stringify(args.chunk), JSON.stringify(payload));
    getLocalDb()
      .prepare(
        `UPDATE runs SET verified_tick = ?, high_water_mm = ?, crashed = ?, crash_tick = ?,
            sim_state_json = ?, lease_expires_at = ?, last_steer = ?, last_brake = ?
         WHERE id = ?`,
      )
      .run(
        replayed.state.tick,
        replayed.result.highWaterMm,
        replayed.result.crashed ? 1 : 0,
        replayed.result.crashTick,
        JSON.stringify(replayed.state),
        new Date(Date.now() + LEASE_MS).toISOString(),
        args.chunk.changes.at(-1)?.steer ?? run.last_steer,
        args.chunk.changes.at(-1)?.brake ?? run.last_brake,
        args.runId,
      );
  });
  return { ok: true, ...payload, duplicate: false };
}

export function answerStage(args: {
  subjectId: string;
  runId: string;
  stageId: string;
  choiceId: string;
  revision: number;
}):
  | {
      ok: true;
      safe: boolean;
      complete: boolean;
      highWaterMm: number;
      nextStage: ReturnType<typeof publicStage> | null;
      explanation: string;
    }
  | { ok: false; code: "NOT_FOUND" | "CONFLICT" | "INVALID" } {
  const run = getRun(args.runId);
  if (!run || run.subject_id !== args.subjectId || run.mode !== "route-book") {
    return { ok: false, code: "NOT_FOUND" };
  }
  const stageIndex = ROUTE_BOOK_STAGES.findIndex((stage) => stage.id === args.stageId);
  const stage = ROUTE_BOOK_STAGES[stageIndex];
  if (!stage) {
    return { ok: false, code: "INVALID" };
  }
  const choice = stage.choices.find((item) => item.id === args.choiceId);
  if (!choice) {
    return { ok: false, code: "INVALID" };
  }
  const progress = getLocalDb()
    .prepare(`SELECT revision, answered_at FROM stage_progress WHERE run_id = ? AND stage_id = ?`)
    .get(args.runId, args.stageId) as { revision: number; answered_at: string | null } | undefined;
  if (!progress) {
    return { ok: false, code: "NOT_FOUND" };
  }
  if (progress.revision !== args.revision) {
    return { ok: false, code: "CONFLICT" };
  }
  if (progress.answered_at) {
    return { ok: false, code: "CONFLICT" };
  }
  getLocalDb()
    .prepare(
      `UPDATE stage_progress SET choice_id = ?, answered_at = ?, safe = ?, revision = revision + 1
       WHERE run_id = ? AND stage_id = ?`,
    )
    .run(args.choiceId, nowIso(), choice.safe ? 1 : 0, args.runId, args.stageId);

  if (!choice.safe) {
    const safeCount = (
      getLocalDb()
        .prepare(`SELECT COUNT(*) AS n FROM stage_progress WHERE run_id = ? AND safe = 1`)
        .get(args.runId) as { n: number }
    ).n;
    const highWaterMm = routeBookDistanceMm(safeCount);
    getLocalDb()
      .prepare(`UPDATE runs SET high_water_mm = ?, crashed = 1, state = 'crashed' WHERE id = ?`)
      .run(highWaterMm, args.runId);
    return {
      ok: true,
      safe: false,
      complete: true,
      highWaterMm,
      nextStage: null,
      explanation: "That choice left the reachable corridor. Completed stages still count.",
    };
  }

  const next = ROUTE_BOOK_STAGES[stageIndex + 1];
  const safeCount = stageIndex + 1;
  const highWaterMm = routeBookDistanceMm(safeCount);
  getLocalDb().prepare(`UPDATE runs SET high_water_mm = ? WHERE id = ?`).run(highWaterMm, args.runId);
  if (!next) {
    return {
      ok: true,
      safe: true,
      complete: true,
      highWaterMm,
      nextStage: null,
      explanation: "The route book is complete.",
    };
  }
  getLocalDb()
    .prepare(
      `INSERT INTO stage_progress (run_id, stage_id, choice_id, issued_at, answered_at, safe, revision)
       VALUES (?, ?, NULL, ?, NULL, NULL, 1)`,
    )
    .run(args.runId, next.id, nowIso());
  return {
    ok: true,
    safe: true,
    complete: false,
    highWaterMm,
    nextStage: publicStage(next, 1),
    explanation: "The corridor stayed open.",
  };
}

export function finishRun(args: { subjectId: string; runId: string }):
  | {
      ok: true;
      pending: boolean;
      highWaterMm: number;
      percent: number;
      crashed: boolean;
      verified: boolean;
      projectedPlace: number | null;
    }
  | { ok: false; code: "NOT_FOUND" | "SIM_VERSION_MISMATCH" } {
  const run = getRun(args.runId);
  if (!run || run.subject_id !== args.subjectId) {
    return { ok: false, code: "NOT_FOUND" };
  }
  if (abandonStaleSimRun(run)) {
    return { ok: false, code: "SIM_VERSION_MISMATCH" };
  }
  const verified = run.mode === "route-book" || run.verified_tick > 0 || run.high_water_mm > 0;
  getLocalDb()
    .prepare(`UPDATE runs SET state = 'finished', finished_at = ? WHERE id = ?`)
    .run(nowIso(), args.runId);
  return {
    ok: true,
    pending: run.mode === "drive" && run.verified_tick === 0 && run.high_water_mm === 0,
    highWaterMm: run.high_water_mm,
    percent: run.mode === "practice" ? 0 : percentForDistanceMm(run.high_water_mm),
    crashed: run.crashed === 1,
    verified: run.mode !== "practice" && verified,
    projectedPlace: run.mode === "drive" && verified ? projectedLeaderboardPlace(run.id, run.high_water_mm) : null,
  };
}

export function claimRun(args: { subjectId: string; runId: string }):
  | {
      ok: true;
      entitlementId: string;
      percent: number;
      expiresAt: string;
      highWaterMm: number;
    }
  | { ok: false; code: "NOT_FOUND" | "INVALID" | "RATE_LIMITED" | "CONFLICT" | "SIM_VERSION_MISMATCH" } {
  const run = getRun(args.runId);
  if (!run || run.subject_id !== args.subjectId) {
    return { ok: false, code: "NOT_FOUND" };
  }
  if (abandonStaleSimRun(run)) {
    return { ok: false, code: "SIM_VERSION_MISMATCH" };
  }
  if (countRecent(args.subjectId, "claim") >= CLAIM_LIMIT) {
    return { ok: false, code: "RATE_LIMITED" };
  }
  if (run.mode === "practice") {
    return { ok: false, code: "INVALID" };
  }
  if (run.state !== "finished" && run.state !== "crashed") {
    const finished = finishRun({ subjectId: args.subjectId, runId: args.runId });
    if (!finished.ok) {
      return finished;
    }
  }
  const fresh = getRun(args.runId);
  if (!fresh) {
    return { ok: false, code: "NOT_FOUND" };
  }
  const percent = percentForDistanceMm(fresh.high_water_mm);
  if (percent === 0) {
    return { ok: false, code: "INVALID" };
  }
  const issued = issueClaim({
    subjectId: args.subjectId,
    runId: args.runId,
    percent,
    distanceMm: fresh.high_water_mm,
    expiresAt: addHoursIso(REWARD_TTL_HOURS),
  });
  recordRate(args.subjectId, "claim");
  if (fresh.mode === "drive") {
    getLocalDb()
      .prepare(
        `INSERT OR IGNORE INTO scores (run_id, subject_id, alias, distance_mm, moderation, created_at)
         VALUES (?, ?, NULL, ?, 'private', ?)`,
      )
      .run(fresh.id, args.subjectId, fresh.high_water_mm, nowIso());
  }
  return {
    ok: true,
    entitlementId: issued.entitlementId,
    percent: issued.percent,
    expiresAt: issued.expiresAt,
    highWaterMm: fresh.high_water_mm,
  };
}

export function getRunForSubject(subjectId: string, runId: string) {
  const run = getRun(runId);
  if (!run || run.subject_id !== subjectId) {
    return { ok: false as const, code: "NOT_FOUND" as const };
  }
  if (abandonStaleSimRun(run)) {
    return { ok: false as const, code: "SIM_VERSION_MISMATCH" as const };
  }
  return {
    ok: true as const,
    run: {
      id: run.id,
      mode: run.mode,
      state: run.state,
      seed: run.seed,
      simVersion: run.sim_version,
      campaignVersion: run.campaign_version,
      verifiedTick: run.verified_tick,
      highWaterMm: run.high_water_mm,
      crashed: run.crashed === 1,
      percent: run.mode === "practice" ? 0 : percentForDistanceMm(run.high_water_mm),
      leaseExpiresAt: run.lease_expires_at,
    },
  };
}

function projectedLeaderboardPlace(runId: string, distanceMm: number): number {
  // A new entry would be placed after existing ties. Don't count itself on retry.
  const row = getLocalDb().prepare(
    `SELECT COUNT(*) AS ahead FROM scores
     WHERE moderation = 'approved' AND alias IS NOT NULL AND distance_mm >= ? AND run_id <> ?`,
  ).get(distanceMm, runId) as { ahead: number };
  return row.ahead + 1;
}

export function listLeaderboard(): Array<{ alias: string; distanceMm: number; createdAt: string }> {
  return (
    getLocalDb()
      .prepare(
        `SELECT alias, distance_mm, created_at FROM scores
         WHERE moderation = 'approved' AND alias IS NOT NULL
         ORDER BY distance_mm DESC, created_at ASC
         LIMIT 50`,
      )
      .all() as Array<{ alias: string; distance_mm: number; created_at: string }>
  ).map((row) => ({ alias: row.alias, distanceMm: row.distance_mm, createdAt: row.created_at }));
}

export function submitAlias(args: {
  subjectId: string;
  runId: string;
  alias: string;
}): { ok: true } | { ok: false; code: "NOT_FOUND" | "INVALID" } {
  const alias = args.alias.trim();
  if (alias.length < 2 || alias.length > 20 || !/^[a-zA-Z0-9 _-]+$/.test(alias)) {
    return { ok: false, code: "INVALID" };
  }
  const run = getRun(args.runId);
  if (!run || run.subject_id !== args.subjectId || run.mode !== "drive" || run.state !== "finished") {
    return { ok: false, code: "NOT_FOUND" };
  }
  getLocalDb()
    .prepare(`UPDATE scores SET alias = ?, moderation = 'pending' WHERE run_id = ? AND subject_id = ?`)
    .run(alias, args.runId, args.subjectId);
  return { ok: true };
}
