import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resetLocalDbForTests } from "@/server/adapters/local/db";
import { percentForDistanceMm } from "@/server/rewards/campaign";
import { getOrCreateSubjectFromGuestCookie } from "@/server/services/subject";
import { answerStage, claimRun, finishRun, startRun } from "@/server/services/runs";

describe("route book", () => {
  beforeEach(() => {
    process.env.TORQ_SQLITE_PATH = join(mkdtempSync(join(tmpdir(), "torq-")), "torq.sqlite");
    resetLocalDbForTests();
  });

  afterEach(() => {
    resetLocalDbForTests();
  });

  it("awards 15% after three safe stages and a crash", async () => {
    const { subject } = getOrCreateSubjectFromGuestCookie(undefined);
    const started = await startRun({ subjectId: subject.id, mode: "route-book" });
    expect(started.ok).toBe(true);
    if (!started.ok || !started.run.stage) {
      return;
    }
    const first = answerStage({
      subjectId: subject.id,
      runId: started.run.id,
      stageId: started.run.stage.id,
      choiceId: "hold_lane",
      revision: 1,
    });
    expect(first.ok && first.nextStage).toBeTruthy();
    if (!first.ok || !first.nextStage) {
      return;
    }
    const second = answerStage({
      subjectId: subject.id,
      runId: started.run.id,
      stageId: first.nextStage.id,
      choiceId: "slow_yield",
      revision: 1,
    });
    if (!second.ok || !second.nextStage) {
      throw new Error("second stage missing");
    }
    const third = answerStage({
      subjectId: subject.id,
      runId: started.run.id,
      stageId: second.nextStage.id,
      choiceId: "wait_fall",
      revision: 1,
    });
    if (!third.ok || !third.nextStage) {
      throw new Error("third stage missing");
    }
    const crash = answerStage({
      subjectId: subject.id,
      runId: started.run.id,
      stageId: third.nextStage.id,
      choiceId: "outrun",
      revision: 1,
    });
    expect(crash.ok && crash.complete).toBe(true);
    finishRun({ subjectId: subject.id, runId: started.run.id });
    const claimed = claimRun({ subjectId: subject.id, runId: started.run.id });
    expect(claimed.ok).toBe(true);
    if (claimed.ok) {
      expect(claimed.percent).toBe(15);
    }
  });

  it("treats checkpoint boundaries as inclusive", () => {
    expect(percentForDistanceMm(499_999)).toBe(0);
    expect(percentForDistanceMm(500_000)).toBe(5);
    expect(percentForDistanceMm(1_500_000)).toBe(10);
    expect(percentForDistanceMm(3_000_000)).toBe(15);
    expect(percentForDistanceMm(10_000_000)).toBe(25);
  });
});
