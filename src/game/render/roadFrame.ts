import type { RoadSample, WorldView } from "@/contracts/sim";
import { BIOMES } from "@/game/definitions";

export type CliffSide = -1 | 1;

export type RoadFrame = {
  x: number;
  y: number;
  z: number;
  heading: number;
  halfWidthM: number;
  corridorM: number;
  surface: RoadSample["surface"];
  biome: RoadSample["biome"];
  bank: number;
  wallSide: CliffSide;
  seaSide: CliffSide;
  curvatureMilliDegPerM: number;
};

export function cliffSides(sample: RoadSample): { wallSide: CliffSide; seaSide: CliffSide } {
  const wallSide: CliffSide = sample.wallSide === 1 || sample.wallSide === -1 ? sample.wallSide : -1;
  const seaSide: CliffSide = sample.seaSide === 1 || sample.seaSide === -1 ? sample.seaSide : ((wallSide === 1 ? -1 : 1) as CliffSide);
  return { wallSide, seaSide };
}

function unwrapTangentMilliDeg(world: WorldView, sMm: number): number {
  const s = Math.max(0, sMm);
  const s0 = Math.floor(s / 1_000) * 1_000;
  const a = world.sampleRoad(s0).tangentMilliDeg;
  const b = world.sampleRoad(s0 + 1_000).tangentMilliDeg;
  let delta = b - a;
  if (delta > 180_000) delta -= 360_000;
  if (delta < -180_000) delta += 360_000;
  return a + delta * ((s - s0) / 1_000);
}

export function roadPoint(world: WorldView, sMm: number, lateralMm: number): RoadFrame {
  const sample = world.sampleRoad(Math.max(0, sMm));
  const heading = (unwrapTangentMilliDeg(world, sMm) / 1000) * (Math.PI / 180);
  // Heading 0 looks along +Z. With Y up, screen-right is -X, so +lateral (driver's right) uses -X.
  const rightX = -Math.cos(heading);
  const rightZ = Math.sin(heading);
  const backM = sMm < 0 ? sMm / 1000 : 0;
  const { wallSide, seaSide } = cliffSides(sample);
  return {
    x: sample.xMm / 1000 + Math.sin(heading) * backM + rightX * (lateralMm / 1000),
    y: sample.yMm / 1000,
    z: sample.zMm / 1000 + Math.cos(heading) * backM + rightZ * (lateralMm / 1000),
    heading,
    halfWidthM: sample.halfWidthMm / 1000,
    corridorM: (sample.halfWidthMm + BIOMES[sample.biome].corridorExtraMm) / 1000,
    surface: sample.surface,
    biome: sample.biome,
    bank: (sample.bankMilliDeg / 1000) * (Math.PI / 180),
    wallSide,
    seaSide,
    curvatureMilliDegPerM: sample.curvatureMilliDegPerM ?? 0,
  };
}

export function corridorLimitMm(sample: RoadSample): number {
  return sample.halfWidthMm + BIOMES[sample.biome].corridorExtraMm;
}
