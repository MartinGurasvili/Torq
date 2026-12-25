import { describe, expect, it } from "vitest";
import { EXPEDITION_4X4, OPENING_CLEAR_MM, OPENING_TRAFFIC_MM } from "@/game/definitions";
import { SIM_VERSION, createInitialState, createWorld, step, type SimState, type WorldView } from "@/game/sim";
import { envelopesOverlap } from "@/game/sim/actors";
import { worldInternals } from "@/game/sim/world";

const SEEDS = [1, 7, 15, 42, 99, 424242] as const;

function followRoad(state: SimState, world: WorldView, targetLat: number): number {
  const sample = world.sampleRoad(state.vehicle.sMm);
  const curve = (sample.curvatureMilliDegPerM / 28) | 0;
  const centre = ((targetLat - state.vehicle.lateralMm) / 16) | 0;
  const heading = ((-state.vehicle.headingMilliDeg / 30) | 0);
  const steer = curve + centre + heading;
  if (steer > 100) return 100;
  if (steer < -100) return -100;
  return steer;
}

function firstTree(seed: number) {
  const world = createWorld(seed, SIM_VERSION);
  const internal = worldInternals(world);
  internal.ensureThroughS(1_600_000);
  const tree = internal.hazards.find((hazard) => hazard.kind === "tree");
  return { world, tree };
}

describe("fallen tree collision", () => {
  it("keeps the opening 600 m free of hazards", () => {
    for (const seed of SEEDS) {
      const world = createWorld(seed, SIM_VERSION);
      const internal = worldInternals(world);
      internal.ensureThroughS(OPENING_TRAFFIC_MM);
      expect(internal.hazards.every((hazard) => hazard.sMm >= OPENING_CLEAR_MM)).toBe(true);
    }
  });

  it("publishes a blocking tree envelope that hits a centred car", () => {
    let checked = 0;
    for (let seed = 1; seed <= 40 && checked < 6; seed += 1) {
      const { tree } = firstTree(seed);
      if (!tree) continue;
      expect(tree.sMm).toBeGreaterThanOrEqual(OPENING_CLEAR_MM);
      expect(
        envelopesOverlap(
          tree.sMm,
          0,
          EXPEDITION_4X4.lengthMm,
          EXPEDITION_4X4.widthMm,
          tree.sMm,
          tree.lateralMm,
          tree.lengthMm,
          tree.widthMm,
        ),
      ).toBe(true);
      expect(
        envelopesOverlap(
          tree.sMm,
          tree.escapeLateralMm,
          EXPEDITION_4X4.lengthMm,
          EXPEDITION_4X4.widthMm,
          tree.sMm,
          tree.lateralMm,
          tree.lengthMm,
          tree.widthMm,
        ),
      ).toBe(false);
      checked += 1;
    }
    expect(checked).toBeGreaterThan(0);
  });

  it("crashes a centred car that drives through the published tree", () => {
    let crashed = 0;
    for (let seed = 1; seed <= 40 && crashed < 4; seed += 1) {
      const { world, tree } = firstTree(seed);
      if (!tree) continue;
      let state = createInitialState({ seed, simVersion: SIM_VERSION });
      while (state.vehicle.sMm < tree.sMm + tree.lengthMm && state.tick < 12_000 && !state.vehicle.crashed) {
        state = step(state, { steer: followRoad(state, world, 0), brake: 0 }, world);
      }
      if (state.vehicle.crashReason !== "tree") continue;
      expect(state.vehicle.crashed).toBe(true);
      crashed += 1;
    }
    expect(crashed).toBeGreaterThan(0);
  });

  it("lets the published escape lane pass the tree", () => {
    let passed = 0;
    for (let seed = 1; seed <= 40 && passed < 4; seed += 1) {
      const { world, tree } = firstTree(seed);
      if (!tree) continue;
      let state = createInitialState({ seed, simVersion: SIM_VERSION });
      const clearS = tree.sMm + tree.lengthMm + 4_000;
      while (state.vehicle.sMm < clearS && state.tick < 12_000 && !state.vehicle.crashed) {
        const approaching = state.vehicle.sMm > tree.sMm - 80_000;
        const target = approaching ? tree.escapeLateralMm : 0;
        state = step(state, { steer: followRoad(state, world, target), brake: 0 }, world);
      }
      if (!state.vehicle.crashed && state.vehicle.sMm >= clearS) passed += 1;
    }
    expect(passed).toBeGreaterThan(0);
  });
});
