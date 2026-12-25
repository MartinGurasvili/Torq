import { describe, expect, it } from "vitest";
import { SIM_VERSION, createInitialState, createWorld, step, type SimState } from "@/game/sim";

const TARGET_MM = 500_000;
const SEED_COUNT = 80;

function scriptedSteer(state: SimState, curvatureMilliDegPerM: number): number {
  let target = 0;
  const warning = state.hazards.find((hazard) => hazard.warning);
  if (warning) target = warning.escapeLateralMm;
  const threat = state.traffic.find(
    (actor) =>
      actor.sMm > state.vehicle.sMm - 2_000 &&
      actor.sMm < state.vehicle.sMm + 36_000 &&
      Math.abs(actor.lateralMm - state.vehicle.lateralMm) < 2_400,
  );
  if (threat && !warning) target = threat.lateralMm > 0 ? -1_800 : 1_800;
  const curve = (curvatureMilliDegPerM / 28) | 0;
  const centre = ((target - state.vehicle.lateralMm) / 16) | 0;
  const heading = ((-state.vehicle.headingMilliDeg / 30) | 0);
  const steer = curve + centre + heading;
  if (steer > 100) return 100;
  if (steer < -100) return -100;
  return steer;
}

function keepOnRoad(state: SimState, seaSide: number, halfWidthMm: number, steer: number): number {
  if (state.vehicle.lateralMm * seaSide > halfWidthMm - 700 && steer * seaSide > 0) {
    return -seaSide * 80;
  }
  return steer;
}

describe("scripted driver", () => {
  it("reaches at least 500 m across many seeds", () => {
    let reached = 0;
    for (let seed = 1; seed <= SEED_COUNT; seed += 1) {
      const world = createWorld(seed, SIM_VERSION);
      let state = createInitialState({ seed, simVersion: SIM_VERSION });
      while (state.vehicle.sMm < TARGET_MM && state.tick < 12_000 && !state.vehicle.crashed) {
        const sample = world.sampleRoad(state.vehicle.sMm);
        const steer = keepOnRoad(
          state,
          sample.seaSide,
          sample.halfWidthMm,
          scriptedSteer(state, sample.curvatureMilliDegPerM),
        );
        state = step(state, { steer, brake: 0 }, world);
      }
      expect(state.vehicle.crashed).toBe(false);
      expect(state.vehicle.sMm).toBeGreaterThanOrEqual(TARGET_MM);
      reached += 1;
    }
    expect(reached).toBe(SEED_COUNT);
  }, 60_000);
});
