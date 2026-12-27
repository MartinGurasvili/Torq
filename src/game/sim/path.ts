import {
  BIOMES,
  isPassSeed,
  CHUNK_LENGTH_MM,
  PATH_EASE_MM,
  type BiomeId,
  type SurfaceId,
} from "@/game/definitions";
import { cosQ15, mulQ15, sinQ15, wrapMilliDeg } from "./math";
import { capeStep } from "./capeCourse";
import { Rng, streamSeed } from "./prng";
import { cliffFlipped, tunnelProfile } from "./tunnels";
import type { CliffSide } from "./types";

const CLEAR_BEND_MILLIDEG = 35_000;
const HAIRPIN_MILLIDEG = 128_000;
const HAIRPIN_SPACING_MM = 1_450_000;
const CLEARANCE_MM = 32_000;
const PLAN_STEP_MM = 8_000;
const OPENING_STRAIGHT_MM = 72_000;
const BEND_PEAK = 490;
const HAIRPIN_PEAK = 520;
const HAIRPIN_EASE_MM = 16_000;
const MAX_STRAIGHT_MM = 80_000;

export function biomeAt(sMm: number, seed: number): BiomeId {
  if (sMm < BIOMES.pine.startSMm) return "highlands";
  if (sMm < BIOMES.rocky.startSMm) return "pine";
  if (sMm < BIOMES.alpine.startSMm) return "rocky";
  if (sMm < 12_000_000) return "alpine";
  if (isPassSeed(seed)) return biomeAt(sMm % 12_000_000, seed);
  const mix = new Rng(streamSeed(seed, "terrain", (sMm / CHUNK_LENGTH_MM) | 0));
  const roll = mix.nextInt(4);
  if (roll === 0) return "highlands";
  if (roll === 1) return "pine";
  if (roll === 2) return "rocky";
  return "alpine";
}

export type PathPose = {
  xMm: number;
  zMm: number;
  heightMm: number;
  headingMilliDeg: number;
  bankMilliDeg: number;
  curvatureMilliDegPerM: number;
  wallSide: CliffSide;
  seaSide: CliffSide;
  surface: SurfaceId;
  biome: BiomeId;
  halfWidthMm: number;
  shoulderMm: number;
  tunnel: boolean;
};

type PathElem = {
  startS: number;
  length: number;
  kind: "straight" | "bend" | "hairpin";
  peak: number;
  ease: number;
  turnMilliDeg: number;
};

type PathPlan = {
  elems: PathElem[];
  builtTo: number;
  pose: PathPose;
  trail: Array<{ sMm: number; xMm: number; zMm: number }>;
};

const PLANS = new Map<number, PathPlan>();

export function wallSideForSeed(seed: number): CliffSide {
  return (seed & 1) === 0 ? 1 : -1;
}

function ease(num: number, den: number): number {
  if (den <= 0) return 1_000;
  if (num <= 0) return 0;
  if (num >= den) return 1_000;
  return ((num * 1_000) / den) | 0;
}

function curvatureInElem(elem: PathElem, local: number): number {
  if (elem.kind === "straight" || elem.peak === 0) return 0;
  const rise = ease(local, elem.ease);
  const fall = ease(elem.length - local, elem.ease);
  const gate = rise < fall ? rise : fall;
  return ((elem.peak * gate) / 1_000) | 0;
}

function integratedTurn(elem: PathElem): number {
  let heading = 0;
  for (let local = 1_000; local <= elem.length; local += 1_000) {
    heading += curvatureInElem(elem, local);
  }
  return heading;
}

function fitBend(
  startS: number,
  turnMilliDeg: number,
  peakAbs: number,
  easeMm: number,
  kind: "bend" | "hairpin",
): PathElem {
  const sign = turnMilliDeg < 0 ? -1 : 1;
  const absTurn = turnMilliDeg < 0 ? -turnMilliDeg : turnMilliDeg;
  const peak = sign * peakAbs;
  const rough = ((absTurn / peakAbs) | 0) * 1_000 + easeMm;
  const minimum = easeMm * 2 + 16_000;
  const elem: PathElem = {
    startS,
    length: rough < minimum ? minimum : rough,
    kind,
    peak,
    ease: easeMm,
    turnMilliDeg: 0,
  };
  const limit = elem.length + 48_000;
  while (elem.length < limit) {
    const got = integratedTurn(elem);
    const absGot = got < 0 ? -got : got;
    if (absGot >= absTurn) break;
    elem.length += 1_000;
  }
  elem.turnMilliDeg = integratedTurn(elem);
  return elem;
}

function slopeAt(seed: number, sMm: number): number {
  if (isPassSeed(seed)) return capeStep(sMm, 2);
  const rng = new Rng(streamSeed(seed, "terrain", 900_000 + (((sMm / 48_000) | 0) + 3)));
  return rng.nextRange(-14, 16);
}

function biomeSurface(seed: number, sMm: number, biome: BiomeId): SurfaceId {
  const rng = new Rng(streamSeed(seed, "terrain", 700_000 + ((sMm / 32_000) | 0)));
  const list = BIOMES[biome].surfaces;
  return list[rng.nextInt(list.length)] ?? "tarmac";
}

function startPose(seed: number): PathPose {
  const wallSide = wallSideForSeed(seed);
  return {
    xMm: 0,
    zMm: 0,
    heightMm: 0,
    headingMilliDeg: 0,
    bankMilliDeg: 0,
    curvatureMilliDegPerM: 0,
    wallSide,
    seaSide: (wallSide === 1 ? -1 : 1) as CliffSide,
    surface: "tarmac",
    biome: "highlands",
    halfWidthMm: BIOMES.highlands.halfWidthMm,
    shoulderMm: BIOMES.highlands.corridorExtraMm,
    tunnel: false,
  };
}

function advanceWithCurvature(pose: PathPose, seed: number, sMm: number, curvature: number): PathPose {
  const biome = biomeAt(sMm, seed);
  const headingMilliDeg = wrapMilliDeg(pose.headingMilliDeg + curvature);
  const heightMm = pose.heightMm + slopeAt(seed, sMm);
  const bank = curvature * 6;
  return {
    xMm: pose.xMm + mulQ15(1_000, sinQ15(headingMilliDeg)),
    zMm: pose.zMm + mulQ15(1_000, cosQ15(headingMilliDeg)),
    heightMm,
    headingMilliDeg,
    bankMilliDeg: bank > 8_000 ? 8_000 : bank < -8_000 ? -8_000 : bank,
    curvatureMilliDegPerM: curvature,
    wallSide: pose.wallSide,
    seaSide: pose.seaSide,
    surface: "tarmac",
    biome,
    halfWidthMm: BIOMES[biome].halfWidthMm,
    shoulderMm: BIOMES[biome].corridorExtraMm,
    tunnel: false,
  };
}

function tooClose(
  trail: Array<{ sMm: number; xMm: number; zMm: number }>,
  sMm: number,
  xMm: number,
  zMm: number,
): boolean {
  for (let i = 0; i < trail.length; i += 1) {
    const prev = trail[i];
    if (!prev || sMm - prev.sMm < 80_000 || sMm - prev.sMm > 400_000) continue;
    const dx = xMm - prev.xMm;
    const dz = zMm - prev.zMm;
    if (dx * dx + dz * dz < CLEARANCE_MM * CLEARANCE_MM) return true;
  }
  return false;
}

function simulateElem(
  plan: PathPlan,
  seed: number,
  elem: PathElem,
): { pose: PathPose; trail: Array<{ sMm: number; xMm: number; zMm: number }>; clear: boolean } {
  let pose = plan.pose;
  const trail = plan.trail.slice();
  let clear = true;
  const endS = elem.startS + elem.length;
  for (let s = elem.startS + 1_000; s <= endS; s += 1_000) {
    const local = s - elem.startS;
    pose = advanceWithCurvature(pose, seed, s, curvatureInElem(elem, local));
    if (s % PLAN_STEP_MM === 0) {
      if (tooClose(trail, s, pose.xMm, pose.zMm)) clear = false;
      trail.push({ sMm: s, xMm: pose.xMm, zMm: pose.zMm });
    }
  }
  return { pose, trail, clear };
}

function commitElem(plan: PathPlan, seed: number, elem: PathElem): void {
  const simulated = simulateElem(plan, seed, elem);
  plan.elems.push(elem);
  plan.pose = simulated.pose;
  plan.trail = simulated.trail;
  plan.builtTo = elem.startS + elem.length;
}

function lastHairpinEnd(plan: PathPlan): number {
  for (let i = plan.elems.length - 1; i >= 0; i -= 1) {
    const elem = plan.elems[i];
    if (elem?.kind === "hairpin") return elem.startS + elem.length;
  }
  return -HAIRPIN_SPACING_MM;
}

function appendStraight(plan: PathPlan, seed: number, length: number): void {
  const capped = length > MAX_STRAIGHT_MM ? MAX_STRAIGHT_MM : length < 8_000 ? 8_000 : length;
  commitElem(plan, seed, {
    startS: plan.builtTo,
    length: capped,
    kind: "straight",
    peak: 0,
    ease: 0,
    turnMilliDeg: 0,
  });
}

function tryCommit(plan: PathPlan, seed: number, elem: PathElem): boolean {
  const simulated = simulateElem(plan, seed, elem);
  if (!simulated.clear) return false;
  plan.elems.push(elem);
  plan.pose = simulated.pose;
  plan.trail = simulated.trail;
  plan.builtTo = elem.startS + elem.length;
  return true;
}

function placeBend(
  plan: PathPlan,
  seed: number,
  turnMilliDeg: number,
  peakAbs: number,
  easeMm: number,
  kind: "bend" | "hairpin",
  allowFlip = true,
): boolean {
  const primary = fitBend(plan.builtTo, turnMilliDeg, peakAbs, easeMm, kind);
  if (tryCommit(plan, seed, primary)) return true;
  if (!allowFlip) return false;
  const flipped = fitBend(plan.builtTo, -turnMilliDeg, peakAbs, easeMm, kind);
  return tryCommit(plan, seed, flipped);
}

function extendPlan(plan: PathPlan, seed: number, throughS: number): void {
  while (plan.builtTo < throughS) {
    const index = plan.elems.length;
    const local = new Rng(streamSeed(seed, "terrain", 400_000 + index));
    const sinceHairpin = plan.builtTo - lastHairpinEnd(plan);
    const wantHairpin = plan.builtTo > 1_100_000 && sinceHairpin >= HAIRPIN_SPACING_MM - 60_000;
    if (wantHairpin) {
      const sign = local.chance(1, 2) ? 1 : -1;
      const turn = sign * (HAIRPIN_MILLIDEG + local.nextInt(16_000));
      if (placeBend(plan, seed, turn, HAIRPIN_PEAK, HAIRPIN_EASE_MM, "hairpin")) {
        appendStraight(plan, seed, 36_000 + local.nextInt(20_000));
        continue;
      }
      if (placeBend(plan, seed, turn, HAIRPIN_PEAK - 20, HAIRPIN_EASE_MM, "hairpin")) {
        appendStraight(plan, seed, 40_000);
        continue;
      }
    }

    const wantS = local.chance(1, 2);
    const sign = local.chance(1, 2) ? 1 : -1;
    if (wantS) {
      const firstTurn = sign * (50_000 + local.nextInt(28_000));
      const secondTurn = -sign * (50_000 + local.nextInt(28_000));
      if (placeBend(plan, seed, firstTurn, BEND_PEAK + local.nextInt(20), PATH_EASE_MM, "bend")) {
        const placed = plan.elems[plan.elems.length - 1];
        const placedSign = placed && placed.peak < 0 ? -1 : 1;
        const oppositeTurn = -placedSign * (secondTurn < 0 ? -secondTurn : secondTurn);
        appendStraight(plan, seed, 10_000);
        if (!placeBend(plan, seed, oppositeTurn, BEND_PEAK + local.nextInt(20), PATH_EASE_MM, "bend", false)) {
          appendStraight(plan, seed, 28_000);
        }
        appendStraight(plan, seed, 12_000 + local.nextInt(10_000));
        continue;
      }
    }

    const turn = sign * (CLEAR_BEND_MILLIDEG + 6_000 + local.nextInt(24_000));
    if (!placeBend(plan, seed, turn, BEND_PEAK + local.nextInt(20), PATH_EASE_MM, "bend")) {
      appendStraight(plan, seed, 24_000);
      continue;
    }
    appendStraight(plan, seed, 12_000 + local.nextInt(10_000));
  }
}

function planFor(seed: number, throughS: number): PathPlan {
  let plan = PLANS.get(seed);
  if (!plan) {
    plan = {
      elems: [],
      builtTo: 0,
      pose: startPose(seed),
      trail: [{ sMm: 0, xMm: 0, zMm: 0 }],
    };
    commitElem(plan, seed, {
      startS: 0,
      length: OPENING_STRAIGHT_MM,
      kind: "straight",
      peak: 0,
      ease: 0,
      turnMilliDeg: 0,
    });
    PLANS.set(seed, plan);
  }
  if (plan.builtTo < throughS + 2_000) extendPlan(plan, seed, throughS + 2_000);
  return plan;
}

function elemAt(plan: PathPlan, sMm: number): PathElem {
  let lo = 0;
  let hi = plan.elems.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const elem = plan.elems[mid];
    if (!elem) break;
    if (sMm < elem.startS) hi = mid - 1;
    else if (sMm >= elem.startS + elem.length) lo = mid + 1;
    else return elem;
  }
  return (
    plan.elems[plan.elems.length - 1] ?? {
      startS: 0,
      length: 1,
      kind: "straight",
      peak: 0,
      ease: 0,
      turnMilliDeg: 0,
    }
  );
}

export function startPathPose(seed: number): PathPose {
  if (!isPassSeed(seed)) planFor(seed, 0);
  return startPose(seed);
}

export function curvatureAt(seed: number, sMm: number): number {
  if (isPassSeed(seed)) return capeStep(sMm, 1);
  const s = sMm < 0 ? 0 : sMm;
  const plan = planFor(seed, s);
  const elem = elemAt(plan, s);
  return curvatureInElem(elem, s - elem.startS);
}

export function hairpinAt(seed: number, sMm: number): boolean {
  if (isPassSeed(seed)) return false;
  const s = sMm < 0 ? 0 : sMm;
  const plan = planFor(seed, s + 48_000);
  for (const elem of plan.elems) {
    if (elem.kind !== "hairpin") continue;
    if (s >= elem.startS - 48_000 && s <= elem.startS + elem.length + 24_000) return true;
  }
  return false;
}

export function headingChangeMilliDeg(seed: number, fromS: number, toS: number): number {
  let heading = 0;
  const start = fromS < 0 ? 0 : fromS;
  const end = toS < start ? start : toS;
  for (let s = start + 1_000; s <= end; s += 1_000) {
    heading += curvatureAt(seed, s);
  }
  return heading;
}

export function tightSightAt(seed: number, sMm: number): boolean {
  if (hairpinAt(seed, sMm)) return true;
  const ahead = headingChangeMilliDeg(seed, sMm, sMm + 90_000);
  const abs = ahead < 0 ? -ahead : ahead;
  return abs >= 70_000;
}

function surfaceAt(seed: number, sMm: number, biome: BiomeId): SurfaceId {
  if (isPassSeed(seed)) {
    const station = sMm % 12_000_000;
    if (station >= 8_000_000 || (station >= 5_200_000 && station < 5_650_000)) return "ice";
    return station >= 3_000_000 ? "gravel" : "tarmac";
  }
  if (hairpinAt(seed, sMm)) return "gravel";
  const base = biomeSurface(seed, sMm, biome);
  if (base === "ice" && Math.abs(curvatureAt(seed, sMm)) > 220) return "gravel";
  return base;
}

export function advancePathPose(pose: PathPose, seed: number, sMm: number): PathPose {
  const biome = biomeAt(sMm, seed);
  const curvature = curvatureAt(seed, sMm);
  const next = advanceWithCurvature(pose, seed, sMm, curvature);
  const wallSide = (cliffFlipped(seed, sMm) ? -wallSideForSeed(seed) : wallSideForSeed(seed)) as CliffSide;
  const { tunnel, shoulderMm } = tunnelProfile(seed, sMm, BIOMES[biome].corridorExtraMm);
  return {
    ...next,
    // The bore keeps snow and ice off the carriageway.
    surface: tunnel ? "tarmac" : surfaceAt(seed, sMm, biome),
    biome,
    halfWidthMm: BIOMES[biome].halfWidthMm,
    wallSide,
    seaSide: -wallSide as CliffSide,
    shoulderMm,
    tunnel,
  };
}
