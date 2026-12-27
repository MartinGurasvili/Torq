import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { SIM_VERSION, createInitialState, createWorld, replayChunk } from "@/game/sim";
import { getLocalDb, resetLocalDbForTests } from "@/server/adapters/local/db";
import { appendChunk, finishRun, startRun } from "@/server/services/runs";
import { getOrCreateSubjectFromGuestCookie } from "@/server/services/subject";

describe("server replay integration", () => {
  beforeEach(() => {
    process.env.TORQ_SQLITE_PATH = join(mkdtempSync(join(tmpdir(), "torq-")), "torq.sqlite");
    resetLocalDbForTests();
  });

  afterEach(() => {
    resetLocalDbForTests();
  });

  it("accepts a consecutive drive chunk and stores verified progress", async () => {
    const { subject } = getOrCreateSubjectFromGuestCookie(undefined);
    const started = await startRun({ subjectId: subject.id, mode: "drive" });
    expect(started.ok).toBe(true);
    if (!started.ok) {
      return;
    }
    const world = createWorld(started.run.seed, started.run.simVersion);
    const state = createInitialState({ seed: started.run.seed, simVersion: started.run.simVersion });
    const chunk = {
      firstTick: 0,
      lastTick: 60,
      changes: [{ tick: 0, steer: 0, brake: 0 }],
      pauses: [],
    };
    const local = replayChunk(state, world, chunk);
    const accepted = await appendChunk({
      subjectId: subject.id,
      runId: started.run.id,
      seq: 1,
      chunk,
    });
    expect(accepted.ok).toBe(true);
    if (accepted.ok) {
      expect(accepted.highWaterMm).toBe(local.result.highWaterMm);
      expect(accepted.verifiedTick).toBe(60);
    }
    expect(started.run.simVersion).toBe(SIM_VERSION);
  });

  it("projects a verified score after existing public ties, ignoring private scores", async () => {
    const { subject } = getOrCreateSubjectFromGuestCookie(undefined);
    const start = () => startRun({ subjectId: subject.id, mode: "drive" });
    const run = await start();
    const tied = await start();
    const privateRun = await start();
    const lower = await start();
    if (!run.ok || !tied.ok || !privateRun.ok || !lower.ok) throw new Error("Fixture runs failed");
    const db = getLocalDb();
    const finish = () => finishRun({ subjectId: subject.id, runId: run.run.id });
    expect(finish()).toMatchObject({ projectedPlace: null });
    db.prepare("UPDATE runs SET high_water_mm = ?, verified_tick = ? WHERE id = ?").run(500_000, 1500, run.run.id);
    const score = db.prepare(`INSERT INTO scores (run_id, subject_id, alias, distance_mm, moderation, created_at)
      VALUES (?, ?, 'Driver', ?, ?, '2026-01-01T00:00:00Z')`);
    score.run(tied.run.id, subject.id, 500_000, "approved");
    score.run(privateRun.run.id, subject.id, 900_000, "private");
    score.run(lower.run.id, subject.id, 100_000, "approved");
    score.run(run.run.id, subject.id, 500_000, "approved");
    expect(finish()).toMatchObject({ highWaterMm: 500_000, projectedPlace: 2 });
  });
});
