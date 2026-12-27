import {
  BIOMES,
  isPassSeed,
  CHUNK_LENGTH_MM,
  CONSERVATIVE_ICE_LAT_MM_PER_TICK,
  CONSERVATIVE_LAT_MM_PER_TICK,
  EXPEDITION_4X4,
  HAZARDS,
  ONCOMING_SPEED_MM_PER_TICK,
  OPENING_CLEAR_MM,
  OPENING_TRAFFIC_MM,
  REACTION_TICKS,
  SAMPLE_STEP_MM,
  SAMPLES_PER_CHUNK,
  SURFACES,
  TRUCK_SPEED_MM_PER_TICK,
  WARNING_FLOOR_TICKS,
  type SurfaceId,
} from "@/game/definitions";
import { absInt, lerpInt } from "./math";
import { advancePathPose, biomeAt, hairpinAt, startPathPose, tightSightAt, type PathPose } from "./path";
import { Rng, streamSeed } from "./prng";
import { tunnelsBetween } from "./tunnels";
import type { ChunkProp, RoadSample } from "./types";

export { biomeAt };

export type GeneratedChunk = {
  index: number;
  startSMm: number;
  samples: RoadSample[];
  props: ChunkProp[];
};

export type TrafficSpec = {
  id: number;
  kind: "oncoming" | "truck";
  spawnSMm: number;
  lateralMm: number;
  lengthMm: number;
  widthMm: number;
  speedMmPerTick: number;
};

export type HazardSpec = {
  id: number;
  kind: "tree" | "rockfall" | "avalanche";
  sMm: number;
  lateralMm: number;
  lengthMm: number;
  widthMm: number;
  warnFromTick: number;
  activeFromTick: number;
  activeToTick: number;
  escapeLateralMm: number;
};

export type Pose = PathPose;

export function startPose(seed: number): Pose {
  return startPathPose(seed);
}

function sampleFromPose(sMm: number, pose: Pose): RoadSample {
  return {
    sMm,
    xMm: pose.xMm,
    yMm: pose.heightMm,
    zMm: pose.zMm,
    tangentMilliDeg: pose.headingMilliDeg,
    heightMm: pose.heightMm,
    bankMilliDeg: pose.bankMilliDeg,
    halfWidthMm: pose.halfWidthMm,
    surface: pose.surface,
    biome: pose.biome,
    curvatureMilliDegPerM: pose.curvatureMilliDegPerM,
    wallSide: pose.wallSide,
    seaSide: pose.seaSide,
    shoulderMm: pose.shoulderMm,
    tunnel: pose.tunnel,
  };
}

function advancePose(pose: Pose, seed: number, sMm: number): Pose {
  return advancePathPose(pose, seed, sMm);
}

export function generateChunk(seed: number, index: number, start: Pose): { chunk: GeneratedChunk; end: Pose } {
  const startSMm = index * CHUNK_LENGTH_MM;
  const samples: RoadSample[] = [];
  let pose = { ...start };
  pose.biome = biomeAt(startSMm, seed);
  pose.halfWidthMm = BIOMES[pose.biome].halfWidthMm;
  samples.push(sampleFromPose(startSMm, pose));
  for (let i = 1; i <= SAMPLES_PER_CHUNK; i += 1) {
    const sMm = startSMm + i * SAMPLE_STEP_MM;
    pose = advancePose(pose, seed, sMm);
    samples.push(sampleFromPose(sMm, pose));
  }
  const visual = new Rng(streamSeed(seed, "visual", index));
  const props: ChunkProp[] = [];
  const propCount = 6 + visual.nextInt(8);
  for (let i = 0; i < propCount; i += 1) {
    const local = visual.nextInt(SAMPLES_PER_CHUNK) * SAMPLE_STEP_MM;
    const sample = samples[(local / SAMPLE_STEP_MM) | 0] ?? samples[0];
    if (!sample) continue;
    const side = visual.chance(1, 2) ? 1 : -1;
    const kindRoll = visual.nextInt(3);
    const kind = kindRoll === 0 ? "pine" : kindRoll === 1 ? "rock" : "post";
    props.push({
      kind,
      sMm: sample.sMm,
      lateralMm: side * (sample.halfWidthMm + 1_800 + visual.nextInt(2_400)),
      scaleMilli: 800 + visual.nextInt(500),
    });
  }
  return {
    chunk: { index, startSMm, samples, props },
    end: pose,
  };
}

export function interpolateSample(a: RoadSample, b: RoadSample, sMm: number): RoadSample {
  const den = b.sMm - a.sMm;
  const num = sMm - a.sMm;
  return {
    sMm,
    xMm: lerpInt(a.xMm, b.xMm, num, den),
    yMm: lerpInt(a.yMm, b.yMm, num, den),
    zMm: lerpInt(a.zMm, b.zMm, num, den),
    tangentMilliDeg: lerpInt(a.tangentMilliDeg, b.tangentMilliDeg, num, den),
    heightMm: lerpInt(a.heightMm, b.heightMm, num, den),
    bankMilliDeg: lerpInt(a.bankMilliDeg, b.bankMilliDeg, num, den),
    halfWidthMm: lerpInt(a.halfWidthMm, b.halfWidthMm, num, den),
    surface: num * 2 >= den ? b.surface : a.surface,
    biome: num * 2 >= den ? b.biome : a.biome,
    curvatureMilliDegPerM: lerpInt(a.curvatureMilliDegPerM, b.curvatureMilliDegPerM, num, den),
    wallSide: a.wallSide,
    seaSide: a.seaSide,
    shoulderMm: lerpInt(a.shoulderMm, b.shoulderMm, num, den),
    tunnel: a.tunnel && b.tunnel,
  };
}

function maxApproachSpeed(): number {
  return SURFACES.tarmac.topSpeedMmPerTick;
}

function warningTicksFor(kind: "tree" | "rockfall" | "avalanche", surface: SurfaceId, speed: number): number {
  const base = Math.max(WARNING_FLOOR_TICKS, HAZARDS[kind].warningTicks);
  const ice = surface === "ice" ? 60 : 0;
  const speedPad = speed > 320 ? 40 : 0;
  return base + ice + speedPad;
}

function earliestTickForS(sMm: number): number {
  const speed = maxApproachSpeed();
  return ((sMm + speed - 1) / speed) | 0;
}

export function proveEscape(args: {
  surface: SurfaceId;
  halfWidthMm: number;
  corridorHalfMm: number;
  hazardLatMm: number;
  hazardWidthMm: number;
  escapeLateralMm: number;
  warningTicks: number;
  blockingLatMm: number | null;
}): boolean {
  const escape = args.escapeLateralMm;
  if (absInt(escape) + EXPEDITION_4X4.halfWidthMm > args.corridorHalfMm) return false;
  const hazardMin = args.hazardLatMm - ((args.hazardWidthMm / 2) | 0);
  const hazardMax = args.hazardLatMm + ((args.hazardWidthMm / 2) | 0);
  const carMin = escape - EXPEDITION_4X4.halfWidthMm;
  const carMax = escape + EXPEDITION_4X4.halfWidthMm;
  if (carMax >= hazardMin && carMin <= hazardMax) return false;
  if (args.blockingLatMm !== null) {
    const blockMin = args.blockingLatMm - 1_200;
    const blockMax = args.blockingLatMm + 1_200;
    if (carMax >= blockMin && carMin <= blockMax) return false;
  }
  const need = absInt(escape) + EXPEDITION_4X4.halfWidthMm;
  const latSpeed =
    args.surface === "ice" ? CONSERVATIVE_ICE_LAT_MM_PER_TICK : CONSERVATIVE_LAT_MM_PER_TICK;
  const ticks = args.warningTicks - REACTION_TICKS;
  return ticks > 0 && latSpeed * ticks >= need;
}

// Keep dedicated passing zones between obstacles. The climb progressively
// trades these spaces for denser static hazards, without closing the road to cars.
function passingZone(index: number) {
  const station = (index + 0.5) * CHUNK_LENGTH_MM;
  return index % (station < 1_200_000 ? 2 : station < 3_000_000 ? 3 : station < 5_000_000 ? 4 : 6) === 0;
}

export const PASS_TRAFFIC_LEAD_MM = 185_000;

export function generateTrafficForChunk(seed: number, chunk: GeneratedChunk): TrafficSpec[] {
  if (isPassSeed(seed)) {
    const mid = chunk.samples[64];
    if (!mid || chunk.index < 4 || !passingZone(chunk.index)) return [];
    // Trigger just after the preceding obstacle. At 30–130 km/h the cars
    // meet the player inside this gap, even under sustained braking.
    const { lengthMm, widthMm } = HAZARDS.oncoming;
    // The second trigger in chunk eight would land inside the restart countdown.
    const offsets = chunk.index === 8 ? [0] : [0, 42_000];
    return offsets.map((offset, i) => ({
      id: chunk.index * 16 + i + 1, kind: "oncoming",
      spawnSMm: mid.sMm - 120_000 + PASS_TRAFFIC_LEAD_MM + offset,
      lateralMm: mid.halfWidthMm - widthMm / 2 - 550,
      speedMmPerTick: ONCOMING_SPEED_MM_PER_TICK, lengthMm, widthMm,
    }));
  }
  const rng = new Rng(streamSeed(seed, "traffic", chunk.index));
  const specs: TrafficSpec[] = [];
  if (chunk.startSMm < OPENING_TRAFFIC_MM) return specs;
  if (chunk.index === 0 && rng.chance(1, 3)) return specs;
  const density = Math.min(3, 1 + ((chunk.index / 12) | 0));
  for (let slot = 0; slot < density; slot += 1) {
    if (!rng.chance(2, 3) && chunk.index < 4) continue;
    const sample = chunk.samples[20 + rng.nextInt(80)] ?? chunk.samples[0];
    if (!sample) continue;
    const oncoming = rng.chance(1, 2);
    const kind = oncoming ? "oncoming" : "truck";
    const lane = oncoming ? 1 : -1;
    const trafficHalf = (HAZARDS[kind].widthMm / 2) | 0;
    const laneLat = sample.halfWidthMm - trafficHalf - 250;
    const spawnSMm = sample.sMm + (oncoming ? 40_000 : 0);
    if (spawnSMm < OPENING_TRAFFIC_MM) continue;
    if (hairpinAt(seed, spawnSMm) || tightSightAt(seed, sample.sMm)) continue;
    specs.push({
      id: chunk.index * 16 + slot + 1,
      kind,
      spawnSMm,
      lateralMm: lane * laneLat,
      lengthMm: HAZARDS[kind].lengthMm,
      widthMm: HAZARDS[kind].widthMm,
      speedMmPerTick: oncoming ? ONCOMING_SPEED_MM_PER_TICK : TRUCK_SPEED_MM_PER_TICK,
    });
  }
  return specs;
}

export function generateHazardsForChunk(
  seed: number,
  chunk: GeneratedChunk,
  traffic: TrafficSpec[],
): HazardSpec[] {
  const rng = new Rng(streamSeed(seed, "hazard", chunk.index));
  const hazards: HazardSpec[] = [];
  const mid = chunk.samples[64] ?? chunk.samples[0];
  if (!mid) return hazards;
  if (mid.sMm < OPENING_CLEAR_MM) return hazards;
  if (hairpinAt(seed, mid.sMm) || tightSightAt(seed, mid.sMm)) return hazards;
  const corridorHalfMm = mid.halfWidthMm + mid.shoulderMm;
  const speed = maxApproachSpeed();

  const tryPlace = (
    kind: "tree" | "rockfall" | "avalanche",
    sMm: number,
    lateralMm: number,
    lengthMm: number,
    widthMm: number,
    escapeLateralMm: number,
  ): void => {
    const warningTicks = warningTicksFor(kind, mid.surface, speed);
    const activeFromTick = earliestTickForS(sMm);
    const warnFromTick = Math.max(0, activeFromTick - warningTicks);
    const blocker = traffic.find((t) => absInt(t.spawnSMm - sMm) < 24_000);
    const ok = proveEscape({
      surface: mid.surface,
      halfWidthMm: mid.halfWidthMm,
      corridorHalfMm,
      hazardLatMm: lateralMm,
      hazardWidthMm: widthMm,
      escapeLateralMm,
      warningTicks,
      blockingLatMm: blocker ? blocker.lateralMm : null,
    });
    if (!ok) return;
    hazards.push({
      id: 100_000 + chunk.index * 16 + hazards.length + 1,
      kind,
      sMm,
      lateralMm,
      lengthMm,
      widthMm,
      warnFromTick,
      activeFromTick,
      activeToTick: activeFromTick + HAZARDS[kind].activeTicks,
      escapeLateralMm,
    });
  };

  if (isPassSeed(seed)) {
    // Reserve a whole approach for each obstacle. Keep the escape proof and
    // warning floor even at the summit, where traction is lowest.
    if (passingZone(chunk.index)) return hazards;
    // Leave a clear sight line into each portal and time to adjust on the way out.
    const sMm = mid.sMm + rng.nextRange(-6, 6) * SAMPLE_STEP_MM;
    if (tunnelsBetween(seed, sMm - 95_000, sMm + 65_000).length > 0) return hazards;
    const roll = rng.chance(1, 2) ? 1 : -1;
    const kind = chunk.index === 5 || (mid.sMm < 5_000_000 && rng.chance(1, 3))
      ? "tree" : mid.sMm > 3_000_000 && !passingZone(chunk.index - 1) && rng.chance(1, 5) ? "avalanche" : "rockfall";
    const def = HAZARDS[kind];
    const offset = kind === "rockfall" ? 920 : 600;
    // Trees come down off the bank. Only rockfall can settle in either lane.
    const edge = kind === "avalanche" ? -mid.wallSide : kind === "tree" ? mid.wallSide : roll;
    const escape = kind === "avalanche" ? mid.halfWidthMm + 700 : 2180;
    if (kind === "tree") {
      // A full-size pine reaches from its roots on the bank to just past the
      // centre line, so nothing can slip between the trunk and the wall.
      const bankMm = corridorHalfMm, tipMm = -400;
      tryPlace(kind, sMm, edge * (((bankMm + tipMm) / 2) | 0), def.lengthMm, bankMm - tipMm, -edge * escape);
      return hazards;
    }
    tryPlace(kind, sMm, edge * offset, def.lengthMm, def.widthMm, -edge * escape);
    return hazards;
  }

  if (chunk.index >= 2 && rng.chance(1, 2) && mid.sMm >= OPENING_CLEAR_MM) {
    const side = rng.chance(1, 2) ? 1 : -1;
    const widthMm = HAZARDS.tree.widthMm;
    const lateralMm = side * (((widthMm / 2) | 0) - 400);
    tryPlace(
      "tree",
      mid.sMm,
      lateralMm,
      HAZARDS.tree.lengthMm,
      widthMm,
      -side * (mid.halfWidthMm - 2_300),
    );
  }

  if (chunk.index >= 6 && rng.chance(1, 3)) {
    const side = rng.chance(1, 2) ? 1 : -1;
    tryPlace(
      "rockfall",
      mid.sMm + 8_000,
      side * 400,
      HAZARDS.rockfall.lengthMm,
      HAZARDS.rockfall.widthMm,
      -side * (mid.halfWidthMm - 2_300),
    );
  }

  if ((mid.biome === "alpine" || chunk.index >= 10) && rng.chance(chunk.index >= 10 ? 1 : 1, chunk.index >= 10 ? 3 : 1)) {
    const wall = mid.wallSide;
    tryPlace(
      "avalanche",
      mid.sMm + 12_000,
      -wall * 600,
      HAZARDS.avalanche.lengthMm,
      HAZARDS.avalanche.widthMm,
      wall * (mid.halfWidthMm + 900),
    );
  }

  return hazards;
}

export function trafficAtTick(spec: TrafficSpec, tick: number): { sMm: number; lateralMm: number } {
  return {
    sMm: spec.spawnSMm + spec.speedMmPerTick * tick,
    lateralMm: spec.lateralMm,
  };
}

export function corridorHalfMm(sample: RoadSample): number {
  return sample.halfWidthMm + sample.shoulderMm;
}