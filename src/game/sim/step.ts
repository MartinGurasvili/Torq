import {
  EXPEDITION_4X4,
  isPassSeed,
  CHECKPOINT_MM,
  INTRO_HANDOVER_TICK,
  RESTART_STATION_MM,
  ROLL_IN_LIMIT_MM,
  PATH_BUILD,
  SIM_VERSION,
  SNOWLINE_MM,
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

// At full cover: grip lost from 256, and the share of 64 by which sideways
// travel trails the steering each tick.
const SNOW_GRIP_LOSS = 76;
const SNOW_SLIDE = 56;

export function createInitialState(args: {
  seed: number;
  simVersion: string;
  startMm?: number;
  restartGrade?: number | null;
}): SimState {
  if (args.simVersion !== SIM_VERSION) {
    throw new Error(`unknown simVersion: ${args.simVersion}`);
  }
  const world = createWorld(args.seed, args.simVersion);
  const restartGrade = args.restartGrade ?? null;
  if (restartGrade !== null && (!isPassSeed(args.seed) || !Number.isInteger(restartGrade) ||
      restartGrade < 0 || restartGrade > CHECKPOINT_MM.length)) {
    throw new Error("Invalid restart grade");
  }
  const sMm = restartGrade === null ? args.startMm ?? 0 : RESTART_STATION_MM;
  if (restartGrade === null &&
      (!Number.isInteger(sMm) || sMm < 0 || sMm > ROLL_IN_LIMIT_MM || (sMm && !isPassSeed(args.seed)))) {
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
      speedMmPerTick: isPassSeed(args.seed)
        ? gradeSpeed(restartGrade ?? 0, restartGrade === null)
        : EXPEDITION_4X4.startSpeedMmPerTick,
      headingMilliDeg: 0,
      slideMmPerTick: 0,
      crashed: false,
      crashReason: null,
      highWaterMm: restartGrade === null ? 0 : CHECKPOINT_MM[0],
    },
    traffic,
    hazards: [...hazardActorsAt(internal, 0, sMm), ...trafficHazardActors(traffic, args.seed, sMm)],
    biome: sample.biome,
    surface: sample.surface,
    restartGrade,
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
  const snow = snowCover(state, sample.tunnel);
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
    heading -= ((heading * surface.headingCentre * (100 - ((snow * 45) / 100 | 0))) / 6_400) | 0;
  }
  // Heading is relative to the tangent. The road frame already applies curvature.
  heading = clampInt(heading, -EXPEDITION_4X4.maxHeadingMilliDeg, EXPEDITION_4X4.maxHeadingMilliDeg);

  // Snow caps the grip of tarmac and gravel. Ice is already below that ceiling.
  const grip = Math.min(surface.grip, 256 - ((snow * SNOW_GRIP_LOSS) / 100 | 0));
  const steered = ((heading * speed * grip) / (EXPEDITION_4X4.latFromHeading * 256)) | 0;
  // Tyres on dry ground track the steering exactly. Packed snow lets the car
  // carry on sideways, so it needs an earlier turn and some opposite lock.
  const latVel = snow ? slideToward(state.vehicle.slideMmPerTick, steered, snow) : steered;

  const nextS = state.vehicle.sMm + speed;
  const nextLat = state.vehicle.lateralMm + latVel;
  const nextSample = world.sampleRoad(nextS);
  const corridor = corridorHalfMm(nextSample);

  let crashReason: string | null = null;
  let impactS = nextS;
  const seaEdge = nextLat * nextSample.seaSide;
  const wallEdge = nextLat * nextSample.wallSide;
  // Both sides are walls underground, where the cliff also changes sides.
  if (!nextSample.tunnel && seaEdge + EXPEDITION_4X4.halfWidthMm > nextSample.halfWidthMm + 200) {
    crashReason = "sea";
    impactS = state.vehicle.sMm + ((speed / 2) | 0);
  } else if ((nextSample.tunnel ? absInt(nextLat) : wallEdge) + EXPEDITION_4X4.halfWidthMm > corridor) {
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
    const load = isPassSeed(state.seed) ? Math.min(1,
      Math.abs(heading) / 12000 * (speed / 417) ** 2 + Math.abs(nextSample.curvatureMilliDegPerM) / 1800) : 0;
    const braking = Math.round(drive.brake * (1 - 0.2 * load) * (1 - 0.0045 * snow));
    // Reward distance excludes the cinematic and countdown. On the pass, grip,
    // braking and shoulders still depend on terrain; cruising pace depends on tier.
    const pass = isPassSeed(state.seed);
    const cruise = pass ? gradeSpeed(speedGrade(state), state.restartGrade === null) : nextSurface.topSpeedMmPerTick;
    speed = nextSpeed(speed, braking, nextSurface, nextOnShoulder, nextOnWallShoulder, cruise);
    if (pass) speed = Math.max(139, speed); // 30 km/h rolling minimum; impacts still stop the car.
    if (!braking && load > 0.4 && speed > 250) speed -= Math.round(2 * load);
  }

  const connectedS = crashReason ? impactS : nextS;
  // A fly-by is not credited mileage. Only integrate forward progress after control.
  const highWaterMm = isPassSeed(state.seed)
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
      slideMmPerTick: crashReason ? 0 : latVel,
      crashed: crashReason !== null,
      crashReason,
      highWaterMm,
    },
    traffic,
    hazards: [...hazards, ...trafficHazardActors(traffic, state.seed, crashReason ? impactS : nextS)],
    biome: biomeSample.biome,
    surface: biomeSample.surface,
    restartGrade: state.restartGrade,
  };
}

// One grade per checkpoint. A restarted run stays a grade below a fresh run at
// the same distance, and never below the grade it resumed at.
export function speedGrade(state: SimState): number {
  const earned = CHECKPOINT_MM.filter((threshold) => state.vehicle.highWaterMm >= threshold).length;
  return state.restartGrade === null ? earned : Math.max(state.restartGrade, earned - 1);
}

function gradeSpeed(grade: number, fresh: boolean): number {
  // Blend the faster rolling start into the usual progression by checkpoint two.
  if (fresh && grade < 2) {
    const start = EXPEDITION_4X4.passStartSpeedMmPerTick;
    return start + grade * Math.round((SURFACES.tarmac.topSpeedMmPerTick + 74 - start) / 2);
  }
  return SURFACES.tarmac.topSpeedMmPerTick + 37 * grade; // 8 km/h at 60 ticks/s
}

// Percent. It arrives over 60 m at the drawn snowline, then hardens with altitude.
function snowCover(state: SimState, sheltered: boolean): number {
  if (sheltered || !isPassSeed(state.seed)) return 0;
  const past = state.vehicle.highWaterMm - SNOWLINE_MM;
  if (past <= 0) return 0;
  return past < 60_000 ? ((past * 70) / 60_000) | 0 : Math.min(100, 70 + ((past / 200_000) | 0));
}

function slideToward(slide: number, steered: number, snow: number): number {
  const gap = steered - slide;
  const change = ((gap * (64 - ((snow * SNOW_SLIDE) / 100 | 0))) / 64) | 0;
  // Integer rounding must not leave the car drifting forever.
  return slide + (change || Math.sign(gap));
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
    restartGrade: state.restartGrade,
  };
}