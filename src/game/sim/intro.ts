import { INTRO_HANDOVER_TICK } from "@/game/definitions";
import { clampInt } from "./math";
import type { SimInput, SimState, WorldView } from "./types";

export { INTRO_HANDOVER_TICK };

export function followCliffRoadInput(
  state: SimState,
  world: WorldView,
  targetLateralMm = 0,
): SimInput {
  if (state.vehicle.crashed) {
    return { steer: 0, brake: 0 };
  }
  const look = world.sampleRoad(state.vehicle.sMm + 18_000);
  const here = world.sampleRoad(state.vehicle.sMm);
  const delta = targetLateralMm - state.vehicle.lateralMm;
  const seaDodge =
    targetLateralMm * here.seaSide > 200 &&
    state.vehicle.lateralMm * here.seaSide > -200 &&
    Math.abs(delta) < 800;
  const changingLane = targetLateralMm !== 0 && Math.abs(delta) > 80 && !seaDodge;
  const curveSteer = clampInt((look.curvatureMilliDegPerM + here.curvatureMilliDegPerM) / 36, -40, 40);
  const centreSteer = changingLane
    ? clampInt((delta / 6) | 0, -100, 100)
    : clampInt((delta / 12) | 0, -70, 70);
  const headingSteer = changingLane
    ? clampInt((-state.vehicle.headingMilliDeg / 80) | 0, -36, 36)
    : clampInt((-state.vehicle.headingMilliDeg / 28) | 0, -60, 60);
  return {
    steer: clampInt(curveSteer + centreSteer + headingSteer, -100, 100),
    brake: 0,
  };
}

export function introDriveInput(state: SimState, world: WorldView): SimInput {
  const input = followCliffRoadInput(state, world, 0);
  return {
    steer: input.steer,
    brake: state.vehicle.crashed ? 0 : state.tick + 12 >= INTRO_HANDOVER_TICK ? 8 : 0,
  };
}

export function sampleCliffRoad(world: WorldView, sMm: number) {
  return world.sampleRoad(sMm);
}
