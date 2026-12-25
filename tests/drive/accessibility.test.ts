import { describe, expect, it } from "vitest";
import { SIM_VERSION, createInitialState, createWorld, creditedDistanceMm, step } from "@/game/sim";

describe("accessible drive inputs", () => {
  it("needs only quantised steer and brake, with auto-accelerate and no throttle", () => {
    const world = createWorld(15, SIM_VERSION);
    let state = createInitialState({ seed: 15, simVersion: SIM_VERSION });
    const startSpeed = state.vehicle.speedMmPerTick;
    state = step(state, { steer: 0, brake: 0 }, world);
    expect(state.vehicle.speedMmPerTick).toBeGreaterThanOrEqual(startSpeed);
    const left = step(state, { steer: -100, brake: 0 }, world);
    const right = step(state, { steer: 100, brake: 0 }, world);
    expect(left.vehicle.lateralMm).toBeLessThan(right.vehicle.lateralMm);
  });

  it("lets a full brake reduce speed without a pointer or audio cue", () => {
    const world = createWorld(15, SIM_VERSION);
    let state = createInitialState({ seed: 15, simVersion: SIM_VERSION });
    for (let i = 0; i < 90; i += 1) state = step(state, { steer: 0, brake: 0 }, world);
    const fast = state.vehicle.speedMmPerTick;
    for (let i = 0; i < 30; i += 1) state = step(state, { steer: 0, brake: 100 }, world);
    expect(state.vehicle.speedMmPerTick).toBeLessThan(fast);
    expect(creditedDistanceMm(state)).toBeGreaterThan(0);
  });

  it("exposes crash reasons as plain strings for text results", () => {
    const world = createWorld(15, SIM_VERSION);
    let state = createInitialState({ seed: 15, simVersion: SIM_VERSION });
    for (let i = 0; i < 2_400 && !state.vehicle.crashed; i += 1) {
      state = step(state, { steer: 100, brake: 0 }, world);
    }
    if (state.vehicle.crashed) {
      expect(typeof state.vehicle.crashReason).toBe("string");
    }
  });
});
