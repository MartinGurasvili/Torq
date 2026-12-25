import { describe, expect, it } from "vitest";
import { SIM_VERSION, createInitialState, createWorld, step } from "@/game/sim";

describe("performance budget", () => {
  it("steps 10 seconds of 60 Hz simulation well under a frame budget batch", () => {
    const world = createWorld(2026, SIM_VERSION);
    let state = createInitialState({ seed: 2026, simVersion: SIM_VERSION });
    const started = performance.now();
    for (let i = 0; i < 600; i += 1) {
      state = step(state, { steer: i % 50 === 0 ? 25 : 0, brake: 0 }, world);
    }
    const elapsed = performance.now() - started;
    expect(state.tick).toBe(600);
    expect(elapsed).toBeLessThan(250);
  });
});
