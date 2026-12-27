import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { GET as getRunRoute } from "@/app/api/v1/runs/[id]/route";
import { CHECKPOINT_MM, isPassSeed, PATH_BUILD, RESTART_STATION_MM, SIM_VERSION } from "@/game/definitions";
import { createInitialState } from "@/game/sim";
import { getLocalDb, resetLocalDbForTests } from "@/server/adapters/local/db";
import { addHoursIso } from "@/server/ids";
import { getBestReward } from "@/server/rewards/entitlements";
import {
  appendChunk,
  claimRun,
  finishRun,
  getRunForSubject,
  startRun,
} from "@/server/services/runs";
import { getOrCreateSubjectFromGuestCookie } from "@/server/services/subject";

function insertRun(args: {
  subjectId: string;
  runId: string;
  simVersion: string;
  state: string;
  highWaterMm: number;
  verifiedTick?: number;
  simStateJson?: string | null;
}): void {
  getLocalDb()
    .prepare(
      `INSERT INTO runs (
        id, subject_id, seed, sim_version, campaign_version, nonce_digest, mode, state,
        verified_tick, high_water_mm, crashed, crash_tick, last_steer, last_brake,
        sim_state_json, lease_expires_at, created_at, finished_at
      ) VALUES (?, ?, 7, ?, 'campaign-1', 'nonce', 'drive', ?, ?, ?, 0, NULL, 0, 0, ?, ?, ?, ?)`,
    )
    .run(
      args.runId,
      args.subjectId,
      args.simVersion,
      args.state,
      args.verifiedTick ?? 0,
      args.highWaterMm,
      args.simStateJson ?? JSON.stringify({ simVersion: args.simVersion, tick: args.verifiedTick ?? 0 }),
      addHoursIso(1),
      addHoursIso(0),
      args.state === "finished" ? addHoursIso(0) : null,
    );
}

function runState(runId: string): { state: string; high_water_mm: number; sim_version: string } {
  return getLocalDb()
    .prepare(`SELECT state, high_water_mm, sim_version FROM runs WHERE id = ?`)
    .get(runId) as { state: string; high_water_mm: number; sim_version: string };
}

describe("sim version run migration", () => {
  beforeEach(() => {
    process.env.TORQ_SQLITE_PATH = join(mkdtempSync(join(tmpdir(), "torq-sim-version-")), "torq.sqlite");
    resetLocalDbForTests();
  });

  afterEach(() => {
    resetLocalDbForTests();
  });

  it("validates the scenic roll-in on the server without awarding distance", async () => {
    const subjectId = getOrCreateSubjectFromGuestCookie(undefined).subject.id;
    expect((await startRun({ subjectId, mode: "drive", startMm: 900000 })).ok).toBe(false);
    const run = await startRun({ subjectId, mode: "drive", startMm: 120000 });
    if (!run.ok) throw new Error(run.code);
    expect(isPassSeed(run.run.seed)).toBe(true);
    expect(run.run.restartGrade).toBeNull();
    expect(run.run.startMm).toBe(120000);
    expect(runState(run.run.id).high_water_mm).toBe(0);
  });

  it("restarts only an owned finished route with fresh run state", async () => {
    const subjectId = getOrCreateSubjectFromGuestCookie(undefined).subject.id;
    const other = getOrCreateSubjectFromGuestCookie(undefined).subject.id;
    const original = await startRun({ subjectId, mode: "drive" });
    if (!original.ok) throw new Error(original.code);
    const restartOf = original.run.id;
    finishRun({ subjectId, runId: restartOf });
    const foreign = await startRun({ subjectId: other, mode: "drive", restartOf });
    expect(foreign.ok).toBe(false);
    const fresh = await startRun({ subjectId, mode: "drive", restartOf });
    if (!fresh.ok) throw new Error(fresh.code);
    expect(isPassSeed(fresh.run.seed)).toBe(true);
    // It never reached the 5% checkpoint, so it starts over.
    expect(fresh.run).toMatchObject({ startMm: 0, restartGrade: null });
    expect(fresh.run.id).not.toBe(restartOf);
    expect(runState(fresh.run.id).high_water_mm).toBe(0);
  });

  it("restarts from the verified 5% checkpoint one speed grade lower", async () => {
    const subjectId = getOrCreateSubjectFromGuestCookie(undefined).subject.id;
    async function crashAt(runId: string, seed: number, highWaterMm: number, restartGrade: number | null) {
      const state = createInitialState({ seed, simVersion: SIM_VERSION, restartGrade });
      state.vehicle.highWaterMm = highWaterMm;
      getLocalDb()
        .prepare(`UPDATE runs SET sim_state_json = ?, high_water_mm = ?, state = 'finished', finished_at = ? WHERE id = ?`)
        .run(JSON.stringify(state), highWaterMm, addHoursIso(0), runId);
      const next = await startRun({ subjectId, mode: "drive", restartOf: runId });
      if (!next.ok) throw new Error(next.code);
      return next.run;
    }
    const first = await startRun({ subjectId, mode: "drive" });
    if (!first.ok) throw new Error(first.code);
    // Three checkpoints earned is grade 3.
    const second = await crashAt(first.run.id, first.run.seed, CHECKPOINT_MM[2] + 90_000, null);
    expect(second).toMatchObject({ startMm: RESTART_STATION_MM, restartGrade: 2 });
    const stored = getLocalDb().prepare(`SELECT sim_state_json, high_water_mm FROM runs WHERE id = ?`)
      .get(second.id) as { sim_state_json: string; high_water_mm: number };
    expect(JSON.parse(stored.sim_state_json)).toMatchObject({
      seed: second.seed, restartGrade: 2, vehicle: { sMm: RESTART_STATION_MM, highWaterMm: CHECKPOINT_MM[0] },
    });
    // Nothing is claimable until the server has verified some of the new run.
    expect(stored.high_water_mm).toBe(0);
    const third = await crashAt(second.id, second.seed, CHECKPOINT_MM[0] + 40_000, 2);
    expect(third.restartGrade).toBe(1);
    const fourth = await crashAt(third.id, third.seed, CHECKPOINT_MM[0] + 40_000, 0);
    expect(fourth.restartGrade).toBe(0);
  });

  it("abandons an unfinished torq-sim-1 run on resume", async () => {
    const { subject, cookieValue } = getOrCreateSubjectFromGuestCookie(undefined);
    insertRun({
      subjectId: subject.id,
      runId: "run_old_resume",
      simVersion: "torq-sim-1",
      state: "active",
      highWaterMm: 120_000,
      verifiedTick: 60,
    });

    const resumed = getRunForSubject(subject.id, "run_old_resume");
    expect(resumed).toEqual({ ok: false, code: "SIM_VERSION_MISMATCH" });
    expect(runState("run_old_resume")).toEqual({
      state: "abandoned",
      high_water_mm: 120_000,
      sim_version: "torq-sim-1",
    });

    const response = await getRunRoute(
      new Request("http://localhost:3000/api/v1/runs/run_old_resume", {
        headers: { cookie: `torq_guest=${cookieValue}` },
      }),
      { params: Promise.resolve({ id: "run_old_resume" }) },
    );
    expect(response.status).toBe(409);
    const payload = (await response.json()) as { error?: { code: string; message: string } };
    expect(payload.error?.code).toBe("SIM_VERSION_MISMATCH");
    expect(payload.error?.message).toBe(
      "This run used an older drive simulation. Start a fresh run.",
    );

    const started = await startRun({ subjectId: subject.id, mode: "drive" });
    expect(started.ok).toBe(true);
    if (started.ok) {
      expect(started.run.simVersion).toBe(SIM_VERSION);
    }
  });

  it("abandons an unfinished torq-sim-1 run on chunk submit and writes no mixed checkpoint", async () => {
    const { subject } = getOrCreateSubjectFromGuestCookie(undefined);
    insertRun({
      subjectId: subject.id,
      runId: "run_old_chunk",
      simVersion: "torq-sim-1",
      state: "active",
      highWaterMm: 80_000,
      verifiedTick: 0,
    });

    const submitted = await appendChunk({
      subjectId: subject.id,
      runId: "run_old_chunk",
      seq: 1,
      chunk: {
        firstTick: 0,
        lastTick: 60,
        changes: [{ tick: 0, steer: 0, brake: 0 }],
        pauses: [],
      },
    });
    expect(submitted).toEqual({ ok: false, code: "SIM_VERSION_MISMATCH" });
    expect(runState("run_old_chunk").state).toBe("abandoned");
    const chunks = getLocalDb()
      .prepare(`SELECT COUNT(*) AS n FROM input_chunks WHERE run_id = ?`)
      .get("run_old_chunk") as { n: number };
    expect(chunks.n).toBe(0);
    const stored = getLocalDb()
      .prepare(`SELECT sim_state_json, verified_tick FROM runs WHERE id = ?`)
      .get("run_old_chunk") as { sim_state_json: string; verified_tick: number };
    expect(JSON.parse(stored.sim_state_json).simVersion).toBe("torq-sim-1");
    expect(stored.verified_tick).toBe(0);
  });

  it("abandons an unfinished torq-sim-1 run on finish without awarding it", () => {
    const { subject } = getOrCreateSubjectFromGuestCookie(undefined);
    insertRun({
      subjectId: subject.id,
      runId: "run_old_finish",
      simVersion: "torq-sim-1",
      state: "active",
      highWaterMm: 3_000_000,
      verifiedTick: 600,
    });

    const finished = finishRun({ subjectId: subject.id, runId: "run_old_finish" });
    expect(finished).toEqual({ ok: false, code: "SIM_VERSION_MISMATCH" });
    expect(runState("run_old_finish")).toEqual({
      state: "abandoned",
      high_water_mm: 3_000_000,
      sim_version: "torq-sim-1",
    });
    const claimed = claimRun({ subjectId: subject.id, runId: "run_old_finish" });
    expect(claimed).toEqual({ ok: false, code: "SIM_VERSION_MISMATCH" });
    expect(getBestReward(subject.id)).toBeNull();
  });

  it("keeps a finished torq-sim-1 run, its distance and an earned reward", () => {
    const { subject } = getOrCreateSubjectFromGuestCookie(undefined);
    insertRun({
      subjectId: subject.id,
      runId: "run_old_finished",
      simVersion: "torq-sim-1",
      state: "finished",
      highWaterMm: 3_000_000,
      verifiedTick: 600,
    });

    const resumed = getRunForSubject(subject.id, "run_old_finished");
    expect(resumed.ok).toBe(true);
    if (resumed.ok) {
      expect(resumed.run.state).toBe("finished");
      expect(resumed.run.highWaterMm).toBe(3_000_000);
      expect(resumed.run.simVersion).toBe("torq-sim-1");
      expect(resumed.run.percent).toBe(15);
    }

    const finished = finishRun({ subjectId: subject.id, runId: "run_old_finished" });
    expect(finished.ok).toBe(true);
    if (finished.ok) {
      expect(finished.highWaterMm).toBe(3_000_000);
      expect(finished.percent).toBe(15);
    }

    const claimed = claimRun({ subjectId: subject.id, runId: "run_old_finished" });
    expect(claimed.ok).toBe(true);
    if (claimed.ok) {
      expect(claimed.percent).toBe(15);
      expect(claimed.highWaterMm).toBe(3_000_000);
    }
    const best = getBestReward(subject.id);
    expect(best?.percent).toBe(15);
    expect(best?.status).toBe("available");
    expect(runState("run_old_finished").state).toBe("finished");
  });

  it("abandons an unfinished torq-sim-3 run started on the earlier path", async () => {
    const { subject } = getOrCreateSubjectFromGuestCookie(undefined);
    insertRun({
      subjectId: subject.id,
      runId: "run_old_path",
      simVersion: SIM_VERSION,
      state: "active",
      highWaterMm: 90_000,
      verifiedTick: 40,
      simStateJson: JSON.stringify({ simVersion: SIM_VERSION, tick: 40 }),
    });

    const resumed = getRunForSubject(subject.id, "run_old_path");
    expect(resumed).toEqual({ ok: false, code: "SIM_VERSION_MISMATCH" });
    expect(runState("run_old_path").state).toBe("abandoned");

    const started = await startRun({ subjectId: subject.id, mode: "drive" });
    expect(started.ok).toBe(true);
    if (started.ok) {
      expect(started.run.simVersion).toBe(SIM_VERSION);
      const stored = getLocalDb()
        .prepare(`SELECT sim_state_json FROM runs WHERE id = ?`)
        .get(started.run.id) as { sim_state_json: string };
      expect(JSON.parse(stored.sim_state_json).pathBuild).toBe(PATH_BUILD);
    }
  });

  it("keeps a finished torq-sim-3 run from the earlier path", () => {
    const { subject } = getOrCreateSubjectFromGuestCookie(undefined);
    insertRun({
      subjectId: subject.id,
      runId: "run_old_path_finished",
      simVersion: SIM_VERSION,
      state: "finished",
      highWaterMm: 3_000_000,
      verifiedTick: 600,
      simStateJson: JSON.stringify({ simVersion: SIM_VERSION, tick: 600 }),
    });

    const resumed = getRunForSubject(subject.id, "run_old_path_finished");
    expect(resumed.ok).toBe(true);
    if (resumed.ok) {
      expect(resumed.run.state).toBe("finished");
      expect(resumed.run.highWaterMm).toBe(3_000_000);
    }
  });
});
