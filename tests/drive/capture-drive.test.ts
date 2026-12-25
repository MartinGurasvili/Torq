import { describe, expect, it } from "vitest";
import { EXPEDITION_4X4, TICK_HZ } from "@/game/definitions";
import { SIM_VERSION, createInitialState, createWorld, step } from "@/game/sim";
import { captureDriveInput } from "@/game/host/captureDrive";

const ALPINE_CAPTURE_MM = 8_000_000;
const SURVIVE_TICKS = 90 * TICK_HZ;
const CAPTURE_SEEDS = [1, 2, 3, 7, 8, 15, 21, 42, 99, 424242] as const;

function seaOverflowMm(world: ReturnType<typeof createWorld>, state: ReturnType<typeof createInitialState>): number {
  const sample = world.sampleRoad(state.vehicle.sMm);
  return (
    state.vehicle.lateralMm * sample.seaSide +
    EXPEDITION_4X4.halfWidthMm -
    (sample.halfWidthMm + 200)
  );
}

describe("capture drive", () => {
  it("survives 90 seconds on the capture seeds without crashing, stalling or leaving the sea edge", () => {
    for (const seed of CAPTURE_SEEDS) {
      const world = createWorld(seed, SIM_VERSION);
      let state = createInitialState({ seed, simVersion: SIM_VERSION });
      let stalled = 0;
      let seaCrossed = false;
      while (state.tick < SURVIVE_TICKS && !state.vehicle.crashed) {
        state = step(state, captureDriveInput(state, world), world);
        stalled = state.vehicle.speedMmPerTick === 0 ? stalled + 1 : 0;
        if (seaOverflowMm(world, state) > 0) seaCrossed = true;
        if (stalled > 90) break;
      }
      expect(seaCrossed, `seed ${seed} crossed the sea edge`).toBe(false);
      expect(stalled, `seed ${seed} stalled at ${state.vehicle.sMm}`).toBeLessThanOrEqual(90);
      expect(
        state.vehicle.crashed,
        `seed ${seed} crashed: ${state.vehicle.crashReason} at ${state.vehicle.sMm} lat ${state.vehicle.lateralMm} ${state.biome}`,
      ).toBe(false);
      expect(state.tick).toBe(SURVIVE_TICKS);
      expect(state.vehicle.speedMmPerTick).toBeGreaterThan(0);
    }
  }, 60_000);

  it("reaches the alpine capture mark on many seeds", () => {
    for (let seed = 1; seed <= 24; seed += 1) {
      const world = createWorld(seed, SIM_VERSION);
      let state = createInitialState({ seed, simVersion: SIM_VERSION });
      let stalled = 0;
      while (state.vehicle.sMm < ALPINE_CAPTURE_MM && !state.vehicle.crashed && state.tick < 60 * 60 * 12) {
        state = step(state, captureDriveInput(state, world), world);
        stalled = state.vehicle.speedMmPerTick === 0 ? stalled + 1 : 0;
        if (stalled > 90) {
          break;
        }
      }
      expect(
        state.vehicle.crashed,
        `seed ${seed} crashed: ${state.vehicle.crashReason} at ${state.vehicle.sMm} lat ${state.vehicle.lateralMm} ${state.biome}`,
      ).toBe(false);
      expect(
        state.vehicle.sMm,
        `seed ${seed} stalled at ${state.vehicle.sMm} lat ${state.vehicle.lateralMm} speed ${state.vehicle.speedMmPerTick} ${state.biome}`,
      ).toBeGreaterThanOrEqual(ALPINE_CAPTURE_MM);
    }
  }, 120_000);
});
