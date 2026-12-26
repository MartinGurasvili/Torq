import {
  EXPEDITION_4X4,
  CAPE_SEED,
  CHECKPOINT_MM,
  INTRO_HANDOVER_TICK,
  ROLL_IN_LIMIT_MM,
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

export function createInitialState(args: { seed: number; simVersion: string; startMm?: number }): SimState {
  if (args.simVersion !== SIM_VERSION) {
    throw new Error(`unknown simVersion: ${args.simVersion}`);
  }
  const world = createWorld(args.seed, args.simVersion);
  const sMm = args.startMm ?? 0;
  if (!Number.isInteger(sMm) || sMm < 0 || sMm > ROLL_IN_LIMIT_MM || (sMm && args.seed !== CAPE_SEED)) {
    throw new Error("Invalid roll-in station");
  }
  const sample = world.sampleRoad(sMm);
  const internal = worldInternals(world);
  const traffic = trafficActorsAt(internal, 0, sMm);
  return {
    tick: 0,
    seed: args.seed >>> 0,
    simVersion: args.simVersion,
    pathBuild: PATH_BUILD,
    vehicle: {
      sMm,
      lateralMm: 0,
      speedMmPerTick: EXPEDITION_4X4.startSpeedMmPerTick,
      headingMilliDeg: 0,
      crashed: false,
      crashReason: null,
      highWaterMm: 0,
    },
    traffic,
    hazards: [...hazardActorsAt(internal, 0, sMm), ...trafficHazardActors(traffic, args.seed, sMm)],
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
    // Reversing lock unloads the steering quicker than building a new turn.
    targetHeading * state.vehicle.headingMilliDeg < 0
      ? Math.trunc(surface.headingRampMilliDeg * 1.5)
      : surface.headingRampMilliDeg,
  );
  if (drive.steer === 0) {
    heading -= ((heading * surface.headingCentre) / 64) | 0;
  }
  // Heading is relative to the tangent. The road frame already applies curvature.
  heading = clampInt(heading, -EXPEDITION_4X4.maxHeadingMilliDeg, EXPEDITION_4X4.maxHeadingMilliDeg);

  const latVel =
    ((heading * speed * surface.grip) / (EXPEDITION_4X4.latFromHeading * 256)) | 0;

  const nextS = state.vehicle.sMm + speed;
  const nextLat = state.vehicle.lateralMm + latVel;
  const nextSample = world.sampleRoad(nextS);
  const corridor = corridorHalfMm(nextSample);
  const nextOnWall = absInt(nextLat) > nextSample.halfWidthMm;
  // Dynamic acceleration & deceleration per stage — more grip and braking at each discount stage
  let accel = surface.accelMmPerTick * (1 + (discount - 0) * 0.5 * Math.min(0.5, discount / 10));
  let decel = Math.max(240, dragMmPerTick * (1 + (discount - 0) * 0.5 * Math.min(0.5, discount / 10)));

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

  const traffic = trafficActorsAt(internal, nextTick, nextS, state);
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
    // Combined tyre load: hard cornering takes away acceleration and some
    // braking force, symmetrically. Never bias road-relative steering.
    const load = state.seed === CAPE_SEED ? Math.min(1,
      Math.abs(heading) / 12000 * (speed / 417) ** 2 + Math.abs(nextSample.curvatureMilliDegPerM) / 1800) : 0;
    const braking = Math.round(drive.brake * (1 - 0.2 * load));
    // Reward distance excludes the cinematic and countdown. On the pass, grip,
    // braking and shoulders still depend on terrain; cruising pace depends on tier.
    const pass = state.seed === CAPE_SEED;
    const cruise = pass ? passCruiseSpeed(state.vehicle.highWaterMm) : nextSurface.topSpeedMmPerTick;
    speed = nextSpeed(speed, braking, nextSurface, nextOnShoulder, nextOnWallShoulder, cruise);
    if (pass) speed = Math.max(139, speed); // 30 km/h rolling minimum; impacts still stop the car.
    if (!braking && load > 0.4 && speed > 250) speed -= Math.round(2 * load);
  }

  const connectedS = crashReason ? impactS : nextS;
  // A fly-by is not credited mileage. Only integrate forward progress after control.
  const highWaterMm = state.seed === CAPE_SEED
    ? state.vehicle.highWaterMm + (state.tick < INTRO_HANDOVER_TICK ? 0 : Math.max(0, connectedS - state.vehicle.sMm))
    : Math.max(connectedS, state.vehicle.highWaterMm);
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
    hazards: [...hazards, ...trafficHazardActors(traffic, state.seed, crashReason ? impactS : nextS)],
    biome: biomeSample.biome,
    surface: biomeSample.surface,
  };
}

function passCruiseSpeed(creditedMm: number) {
  let speed = SURFACES.tarmac.topSpeedMmPerTick;
  for (const threshold of CHECKPOINT_MM) {
    if (creditedMm < threshold) break;
    speed += 37; // 8 km/h at 60 ticks/s
  }
  return speed;
}

function nextSpeed(
  speed: number,
  brake: number,
  surface: (typeof SURFACES)[keyof typeof SURFACES],
  onShoulder: boolean,
  onWallShoulder: boolean,
  cruise: number,
): number {
  let next = speed;
  const target = onShoulder ? surface.shoulderTopSpeedMmPerTick : cruise;
  const rise = surface.accelMmPerTick * 1.5; // Faster acceleration
  const fall = onShoulder
    ? Math.max(surface.dragMmPerTick * 1.2, surface.shoulderDragMmPerTick * 1.2) + (onWallShoulder ? 1 : 0)
    : surface.dragMmPerTick * 1.2; // Faster deceleration
  if (brake > 0) {
    next -= ((surface.brakeMmPerTick * brake) / 100) | 0;
  } else if (next < target) {
    next += rise;
    if (next > target) next = target;
  } else if (next > target) {
    next -= fall;
    if (next < target) next = target;
  }
  // More progressive braking - not a full stop, just a slight slow
  return clampInt(next, 0, SPEED_CEILING_MM_PER_TICK);
}
// Progressively more braking at higher speeds - smooth deceleration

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
  const traffic = trafficActorsAt(world, nextTick, state.vehicle.sMm, state);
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
    hazards: [...hazards, ...trafficHazardActors(traffic, state.seed, state.vehicle.sMm)],
    biome: state.biome,
    surface: state.surface,
  };
}