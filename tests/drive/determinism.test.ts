import { describe, expect, it } from "vitest";
import { SIM_VERSION, createWorld } from "@/game/sim";
import { hashState } from "@/game/sim/hash";
import { driveTicks, replayAll } from "./helpers";

describe("determinism", () => {
  it("repeats identical state hashes for the same seed and inputs", () => {
    const a = driveTicks(42, 600, { steer: 20, brake: 0 });
    const b = driveTicks(42, 600, { steer: 20, brake: 0 });
    expect(hashState(a)).toBe(hashState(b));
    expect(a.vehicle.highWaterMm).toBe(b.vehicle.highWaterMm);
  });

  it("changes outcome when the seed changes", () => {
    const a = createWorld(1, SIM_VERSION).sampleRoad(160_000);
    const b = createWorld(2, SIM_VERSION).sampleRoad(160_000);
    expect(a.xMm !== b.xMm || a.zMm !== b.zMm || a.tangentMilliDeg !== b.tangentMilliDeg).toBe(true);
  });

  it("matches step-loop replay against replayChunk", () => {
    const looped = driveTicks(99, 240, { steer: 12, brake: 10 });
    const replayed = replayAll(99, 240, [
      { tick: 0, steer: 12, brake: 10 },
    ]);
    expect(hashState(looped)).toBe(replayed.hash);
  });
});
