import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { SIM_VERSION, createInitialState, createWorld, replayChunk } from "@/game/sim";
import { resetLocalDbForTests } from "@/server/adapters/local/db";
import { appendChunk, startRun } from "@/server/services/runs";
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
});
