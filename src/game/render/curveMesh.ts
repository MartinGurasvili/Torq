import type { WorldView } from "@/contracts/sim";
import { corridorLimitMm, roadPoint } from "@/game/render/roadFrame";

export const WALL_OUT_MM = [-60, 280, 620, 1_100, 1_800, 2_800, 4_200, 6_200, 8_600];
export const WALL_Y_M = [0.04, 2.4, 5.1, 7.8, 10.4, 12.8, 14.8, 16.2, 16.8];
export const BACK_OUT_MM = [9_800, 15_000, 23_000, 36_000];
export const DROP_OUT_MM = [60, 280, 620, 1_050, 1_700, 2_600, 3_800, 5_400, 7_600, 11_000, 19_000, 31_000, 50_000, 66_000, 78_000];
export const DROP_Y_M = [-0.12, -0.46, -1, -1.6, -2.2, -3.1, -4.5, -6.3, -8.5, -12, -19, -31, -49, -68, -175];
export const CAMERA_WALL_CLEARANCE_MM = 2_200;

/** How tall the cliff stands at this station, as a share of the full wall profile. */
export function cliffRidge(sMm: number) {
  return 0.36 + 0.15 * Math.sin(sMm / 33_000) + 0.07 * Math.sin(sMm / 9_700);
}

function profileHeight(out: readonly number[], heights: readonly number[], outMm: number) {
  let i = 1;
  while (i < out.length - 1 && outMm > out[i]!) i++;
  const t = Math.min(1, Math.max(0, (outMm - out[i - 1]!) / (out[i]! - out[i - 1]!)));
  return heights[i - 1]! + (heights[i]! - heights[i - 1]!) * t;
}

const BANK_OUT_MM = [...WALL_OUT_MM, ...BACK_OUT_MM];
const BANK_Y_M = [...WALL_Y_M, ...BACK_OUT_MM.map((_, i) => 16.4 + i * 7)];

/** Smooth ground height above the road, a given distance out from the wall-side corridor. */
export function bankHeightM(sMm: number, outM: number) {
  return profileHeight(BANK_OUT_MM, BANK_Y_M, outM * 1000) * cliffRidge(sMm);
}

/** Ground height below the road, a given distance out from the valley-side edge. */
export function dropHeightM(outM: number) {
  return profileHeight(DROP_OUT_MM, DROP_Y_M, outM * 1000);
}

export type LateralKind = "road" | "shoulder" | "cliff" | "drop";

const FILL: Record<LateralKind, number> = {
  road: 0.92,
  shoulder: 0.84,
  cliff: 0.72,
  drop: 0.78,
};

export function curveRadiusMm(curvatureMilliDegPerM: number): number {
  const abs = Math.abs(curvatureMilliDegPerM);
  if (abs < 1) {
    return Number.POSITIVE_INFINITY;
  }
  const radPerM = (abs / 1000) * (Math.PI / 180);
  return 1000 / radPerM;
}

/** Positive curvature increases heading toward +X, a left turn, so the inside is -lateral. */
export function insideLateralSign(curvatureMilliDegPerM: number): -1 | 0 | 1 {
  if (curvatureMilliDegPerM > 1) return -1;
  if (curvatureMilliDegPerM < -1) return 1;
  return 0;
}

export function clampInsideLateralMm(
  lateralMm: number,
  curvatureMilliDegPerM: number,
  halfWidthMm: number,
  kind: LateralKind,
): number {
  const inside = insideLateralSign(curvatureMilliDegPerM);
  if (inside === 0 || lateralMm === 0 || Math.sign(lateralMm) !== inside) {
    return lateralMm;
  }
  const radius = curveRadiusMm(curvatureMilliDegPerM);
  if (!Number.isFinite(radius)) {
    return lateralMm;
  }
  const floor = kind === "road" ? Math.min(Math.abs(lateralMm), halfWidthMm) : halfWidthMm + 250;
  const cap = Math.max(floor, radius * FILL[kind]);
  if (Math.abs(lateralMm) <= cap) {
    return lateralMm;
  }
  return inside * cap;
}

export function meshLateralMm(
  world: WorldView,
  sMm: number,
  lateralMm: number,
  kind: LateralKind,
): number {
  const sample = world.sampleRoad(Math.max(0, sMm));
  return clampInsideLateralMm(lateralMm, sample.curvatureMilliDegPerM ?? 0, sample.halfWidthMm, kind);
}

export function stationStepMm(
  curvatureMilliDegPerM: number,
  baseStepMm: number,
  minStepMm: number,
): number {
  const radius = curveRadiusMm(curvatureMilliDegPerM);
  if (!Number.isFinite(radius)) {
    return baseStepMm;
  }
  const arcMm = radius * ((4 * Math.PI) / 180);
  return Math.max(minStepMm, Math.min(baseStepMm, Math.round(arcMm)));
}

export function roadStations(
  world: WorldView,
  startMm: number,
  endMm: number,
  baseStepMm: number,
  minStepMm: number,
): number[] {
  const stations: number[] = [];
  let s = startMm;
  let guard = 0;
  while (s < endMm && guard < 24_000) {
    stations.push(s);
    const sample = world.sampleRoad(Math.max(0, s));
    s += stationStepMm(sample.curvatureMilliDegPerM ?? 0, baseStepMm, minStepMm);
    guard += 1;
  }
  if (stations.length === 0 || stations[stations.length - 1] !== endMm) {
    stations.push(endMm);
  }
  return stations;
}

export function lookAheadMm(curvatureMilliDegPerM: number, baseMm: number): number {
  const abs = Math.abs(curvatureMilliDegPerM);
  if (abs > 900) return Math.min(baseMm, 8_000);
  if (abs > 400) return Math.min(baseMm, 11_000);
  return baseMm;
}

export function wallOutMm(y: number): number {
  if (y <= WALL_Y_M[0]!) {
    return WALL_OUT_MM[0]!;
  }
  for (let i = 1; i < WALL_Y_M.length; i += 1) {
    if (y <= WALL_Y_M[i]!) {
      const span = WALL_Y_M[i]! - WALL_Y_M[i - 1]!;
      const t = span > 0 ? (y - WALL_Y_M[i - 1]!) / span : 0;
      return WALL_OUT_MM[i - 1]! + (WALL_OUT_MM[i]! - WALL_OUT_MM[i - 1]!) * t;
    }
  }
  return WALL_OUT_MM[WALL_OUT_MM.length - 1]!;
}

export function cliffWallScale(
  curvatureMilliDegPerM: number,
  wallSide: number,
  halfWidthMm: number,
  outerMm: number,
): number {
  const inside = insideLateralSign(curvatureMilliDegPerM);
  if (inside === 0 || wallSide !== inside) {
    return 1;
  }
  const radius = curveRadiusMm(curvatureMilliDegPerM);
  if (!Number.isFinite(radius)) {
    return 1;
  }
  const cap = Math.max(halfWidthMm + 250, radius * FILL.cliff);
  if (outerMm <= cap) {
    return 1;
  }
  return cap / outerMm;
}

export function wallFaceLateralMm(world: WorldView, sMm: number, heightM: number): number {
  const sample = world.sampleRoad(Math.max(0, sMm));
  const frame = roadPoint(world, sMm, 0);
  const corridor = corridorLimitMm(sample);
  const scale = cliffWallScale(
    sample.curvatureMilliDegPerM ?? 0,
    frame.wallSide,
    sample.halfWidthMm,
    corridor + 9_800,
  );
  return meshLateralMm(
    world,
    sMm,
    frame.wallSide * (corridor + wallOutMm(heightM) * scale),
    "cliff",
  );
}

export function cameraLateralMm(
  lateralMm: number,
  wallSide: -1 | 1,
  seaSide: -1 | 1,
  halfWidthMm: number,
  corridorMm: number,
  wallFaceLatMm = wallSide * (corridorMm + 80),
): number {
  let next = lateralMm;
  const wallMax = Math.max(halfWidthMm - 200, Math.abs(wallFaceLatMm) - CAMERA_WALL_CLEARANCE_MM);
  const seaMax = halfWidthMm - 180;
  if (next * wallSide > wallMax) next = wallSide * wallMax;
  if (next * seaSide > seaMax) next = seaSide * seaMax;
  return next;
}
