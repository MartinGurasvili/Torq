import {
  EXPEDITION_4X4,
  PATH_BUILD,
  SIM_VERSION,
  SPEED_CEILING_MM_PER_TICK,
  SURFACES,
} from "@/game/definitions";
import { hazardActorsAt, trafficActorsAt, trafficHazardActors, envelopesOverlap } from "./actors";
import { corridorHalfMm } from "./generate";
import { clampInput } from "./input";
import { absInt, clampInt } from "./math";
import type { SimInput, SimState } from "./types";
import { createWorld, worldInternals, type DriveWorld } from "./world";
import type { WorldView } from "./types";

export function createInitialState(args: { seed: number; simVersion: string }): SimState {
  if (args.simVersion !== SIM_VERSION) {
    throw new Error(`unknown simVersion: ${args.simVersion}`);
  }
  const world = createWorld(args.seed, args.simVersion);
  const sample = world.sampleRoad(0);
  const internal = worldInternals(world);
  const traffic = trafficActorsAt(internal, 0, 0);
  return {
    tick: 0,
    seed: args.seed >>> 0,
    simVersion: args.simVersion,
    pathBuild: PATH_BUILD,
    vehicle: {
      sMm: 0,
      lateralMm: 0,
      speedMmPerTick: EXPEDITION_4X4.startSpeedMmPerTick,
      headingMilliDeg: 0,
      crashed: false,
      crashReason: null,
      highWaterMm: 0,
    },
    traffic,
    hazards: [...hazardActorsAt(internal, 0, 0), ...trafficHazardActors(traffic, 0, 0)],
    biome: sample.biome,
    surface: sample.surface,
  };
}

export function creditedDistanceMm(state: SimState): number {
  return state.vehicle.highWaterMm;
}

export function step(state: SimState, input: SimInput, world: WorldView): SimState {
  const internal = worldInternals(world);
  internal.ensureThroughS(state.vehicle.sMm + 80_000);
  const nextTick = state.tick + 1;
  if (state.vehicle.crashed) {
    return freezeCrashed(state, nextTick, internal);
  }

  const drive = clampInput(input);
  const sample = world.sampleRoad(state.vehicle.sMm);
  const surface = SURFACES[sample.surface];
  let speed = state.vehicle.speedMmPerTick;

  const targetHeading = ((drive.steer * EXPEDITION_4X4.maxHeadingMilliDeg) / 100) | 0;
  let heading = approachInt(
    state.vehicle.headingMilliDeg,
    targetHeading,
    surface.headingRampMilliDeg,
  );
  if (drive.steer === 0) {
    heading -= ((heading * surface.headingCentre) / 64) | 0;
  }
  heading -= ((sample.curvatureMilliDegPerM * speed) / 1_000) | 0;
  heading = clampInt(heading, -EXPEDITION_4X4.maxHeadingMilliDeg, EXPEDITION_4X4.maxHeadingMilliDeg);

  const latVel =
    ((heading * speed * surface.grip) / (EXPEDITION_4X4.latFromHeading * 256)) | 0;

  const nextS = state.vehicle.sMm + speed;
  const nextLat = state.vehicle.lateralMm + latVel;
  const nextSample = world.sampleRoad(nextS);
  const corridor = corridorHalfMm(nextSample);

  let crashReason: string | null = null;
  let impactS = nextS;
  const seaEdge = nextLat * nextSample.seaSide;
  const wallEdge = nextLat * nextSample.wallSide;
  if (seaEdge + EXPEDITION_4X4.halfWidthMm > nextSample.halfWidthMm + 200) {
    crashReason = "sea";
    impactS = state.vehicle.sMm + ((speed / 2) | 0);
  } else if (wallEdge + EXPEDITION_4X4.halfWidthMm > corridor) {
    crashReason = "corridor";
    impactS = state.vehicle.sMm + ((speed / 2) | 0);
  }

  const traffic = trafficActorsAt(internal, nextTick, nextS);
  if (!crashReason) {
    for (const actor of traffic) {
      if (
        envelopesOverlap(
          nextS,
          nextLat,
          EXPEDITION_4X4.lengthMm,
          EXPEDITION_4X4.widthMm,
          actor.sMm,
          actor.lateralMm,
          actor.lengthMm,
          actor.widthMm,
        )
      ) {
        crashReason = actor.kind;
        impactS = state.vehicle.sMm + ((speed / 2) | 0);
        break;
      }
    }
  }

  const hazards = hazardActorsAt(internal, nextTick, nextS);
  if (!crashReason) {
    for (const hazard of hazards) {
      if (!hazard.active) continue;
      if (
        envelopesOverlap(
          nextS,
          nextLat,
          EXPEDITION_4X4.lengthMm,
          EXPEDITION_4X4.widthMm,
          hazard.sMm,
          hazard.lateralMm,
          hazard.lengthMm,
          hazard.widthMm,
        )
      ) {
        crashReason = hazard.kind;
        impactS = state.vehicle.sMm + ((speed / 2) | 0);
        break;
      }
    }
  }

  if (!crashReason) {
    const nextSurface = SURFACES[nextSample.surface];
    const nextOnShoulder = absInt(nextLat) > nextSample.halfWidthMm;
    const nextOnWallShoulder = nextOnShoulder && nextLat * nextSample.wallSide > 0;
    speed = nextSpeed(speed, drive.brake, nextSurface, nextOnShoulder, nextOnWallShoulder);
  }

  const connectedS = crashReason ? impactS : nextS;
  const highWaterMm =
    connectedS > state.vehicle.highWaterMm ? connectedS : state.vehicle.highWaterMm;
  const biomeSample = world.sampleRoad(crashReason ? impactS : nextS);

  return {
    tick: nextTick,
    seed: state.seed,
    simVersion: state.simVersion,
    pathBuild: PATH_BUILD,
    vehicle: {
      sMm: crashReason ? impactS : nextS,
      lateralMm: nextLat,
      speedMmPerTick: crashReason ? 0 : speed,
      headingMilliDeg: heading,
      crashed: crashReason !== null,
      crashReason,
      highWaterMm,
    },
    traffic,
    hazards: [...hazards, ...trafficHazardActors(traffic, nextTick, crashReason ? impactS : nextS)],
    biome: biomeSample.biome,
    surface: biomeSample.surface,
  };
}

function nextSpeed(
  speed: number,
  brake: number,
  surface: (typeof SURFACES)[keyof typeof SURFACES],
  onShoulder: boolean,
  onWallShoulder: boolean,
): number {
  let next = speed;
  const target = onShoulder ? surface.shoulderTopSpeedMmPerTick : surface.topSpeedMmPerTick;
  const rise = surface.accelMmPerTick;
  const fall = onShoulder
    ? Math.max(surface.dragMmPerTick, surface.shoulderDragMmPerTick) + (onWallShoulder ? 1 : 0)
    : surface.dragMmPerTick;
  if (brake > 0) {
    next -= ((surface.brakeMmPerTick * brake) / 100) | 0;
  } else if (next < target) {
    next += rise;
    if (next > target) next = target;
  } else if (next > target) {
    next -= fall;
    if (next < target) next = target;
  }
  return clampInt(next, 0, SPEED_CEILING_MM_PER_TICK);
}

function approachInt(current: number, target: number, step: number): number {
  if (current < target) {
    const next = current + step;
    return next > target ? target : next;
  }
  if (current > target) {
    const next = current - step;
    return next < target ? target : next;
  }
  return current;
}

function freezeCrashed(state: SimState, nextTick: number, world: DriveWorld): SimState {
  const traffic = trafficActorsAt(world, nextTick, state.vehicle.sMm);
  const hazards = hazardActorsAt(world, nextTick, state.vehicle.sMm);
  return {
    tick: nextTick,
    seed: state.seed,
    simVersion: state.simVersion,
    pathBuild: PATH_BUILD,
    vehicle: {
      ...state.vehicle,
      speedMmPerTick: 0,
      crashed: true,
    },
    traffic,
    hazards: [...hazards, ...trafficHazardActors(traffic, nextTick, state.vehicle.sMm)],
    biome: state.biome,
    surface: state.surface,
  };
}
