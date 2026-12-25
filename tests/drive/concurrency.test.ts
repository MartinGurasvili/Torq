import { describe, expect, it } from "vitest";
import { hashState } from "@/game/sim/hash";
import { replayAll } from "./helpers";

describe("concurrent replay", () => {
  it("replays independent seeds in parallel without cross-talk", async () => {
    const seeds = [1, 2, 3, 8, 13, 21, 34, 55];
    const sequential = seeds.map((seed) => replayAll(seed, 180).hash);
    const parallel = await Promise.all(seeds.map(async (seed) => replayAll(seed, 180).hash));
    expect(parallel).toEqual(sequential);
  });

  it("keeps two simultaneous worlds isolated", async () => {
    const [a, b, a2] = await Promise.all([
      Promise.resolve(replayAll(77, 120, [{ tick: 0, steer: -30, brake: 0 }])),
      Promise.resolve(replayAll(78, 120, [{ tick: 0, steer: 30, brake: 0 }])),
      Promise.resolve(replayAll(77, 120, [{ tick: 0, steer: -30, brake: 0 }])),
    ]);
    expect(a.hash).toBe(a2.hash);
    expect(a.hash).not.toBe(b.hash);
    expect(hashState(a.state)).toBe(a.hash);
  });
});
