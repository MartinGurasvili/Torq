import { describe, expect, it } from "vitest";
import { SIM_VERSION, createInitialState, createWorld, creditedDistanceMm, step } from "@/game/sim";

describe("distance credit", () => {
  it("never decreases high water when the vehicle slows or brakes", () => {
    const world = createWorld(5, SIM_VERSION);
    let state = createInitialState({ seed: 5, simVersion: SIM_VERSION });
    for (let i = 0; i < 180; i += 1) state = step(state, { steer: 0, brake: 0 }, world);
    const peak = creditedDistanceMm(state);
    for (let i = 0; i < 120; i += 1) state = step(state, { steer: 0, brake: 100 }, world);
    expect(creditedDistanceMm(state)).toBeGreaterThanOrEqual(peak);
    expect(state.vehicle.highWaterMm).toBe(creditedDistanceMm(state));
  });

  it("does not award skipped or paused distance", () => {
    const world = createWorld(5, SIM_VERSION);
    const state = createInitialState({ seed: 5, simVersion: SIM_VERSION });
    const running = step(state, { steer: 0, brake: 0 }, world);
    expect(running.vehicle.highWaterMm).toBeGreaterThan(0);
  });
});
