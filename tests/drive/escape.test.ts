import { describe, expect, it } from "vitest";
import { SIM_VERSION, createInitialState, createWorld, step } from "@/game/sim";
import { worldInternals } from "@/game/sim/world";

describe("avalanche escape trajectories", () => {
  it("can steer into the reserved shoulder after a warning", () => {
    let proved = 0;
    for (let seed = 1; seed <= 40 && proved < 3; seed += 1) {
      const worldView = createWorld(seed, SIM_VERSION);
      const world = worldInternals(worldView);
      world.ensureThroughS(2_400_000);
      const avalanche = world.hazards.find((hazard) => hazard.kind === "avalanche");
      if (!avalanche) continue;
      let state = createInitialState({ seed, simVersion: SIM_VERSION });
      let sawWarning = false;
      const limitS = avalanche.sMm + avalanche.lengthMm;
      while (state.vehicle.sMm < limitS && state.tick < 20_000 && !state.vehicle.crashed) {
        const warning = state.hazards.find((hazard) => hazard.warning);
        const avalancheWarning = warning?.kind === "avalanche" ? warning : undefined;
        if (avalancheWarning) sawWarning = true;
        let target = warning?.escapeLateralMm ?? 0;
        const sample = worldView.sampleRoad(state.vehicle.sMm);
        if (target * sample.seaSide > 0) target = sample.wallSide * (sample.halfWidthMm - 200);
        if (!warning) {
          const threat = state.traffic.find(
            (actor) =>
              actor.sMm > state.vehicle.sMm - 2_000 &&
              actor.sMm < state.vehicle.sMm + 28_000 &&
              Math.abs(actor.lateralMm - state.vehicle.lateralMm) < 2_200,
          );
          if (threat) target = threat.lateralMm > 0 ? -1_800 : 1_800;
        }
        const curve = (sample.curvatureMilliDegPerM / 28) | 0;
        const lane =
          state.vehicle.lateralMm < target - 200 ? 70 : state.vehicle.lateralMm > target + 200 ? -70 : 0;
        let steer = curve + lane + (((-state.vehicle.headingMilliDeg) / 30) | 0);
        if (steer > 100) steer = 100;
        if (steer < -100) steer = -100;
        state = step(state, { steer, brake: 0 }, worldView);
      }
      if (sawWarning && state.vehicle.sMm >= limitS && !state.vehicle.crashed) proved += 1;
    }
    expect(proved).toBeGreaterThan(0);
  });
});
