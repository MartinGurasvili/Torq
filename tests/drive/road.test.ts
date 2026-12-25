import { describe, expect, it } from "vitest";
import { CHUNK_LENGTH_MM, SIM_VERSION, createWorld } from "@/game/sim";

const CLEAR_BEND = 35_000;
const HAIRPIN = 120_000;
const SPEED_MM_PER_S = 25_020;

type Bend = { startS: number; endS: number; heading: number };

function clearBends(seed: number, endS: number): Bend[] {
  const world = createWorld(seed, SIM_VERSION);
  const bends: Bend[] = [];
  let runStart = 0;
  let runHeading = 0;
  let runSign = 0;
  const closeRun = (atS: number) => {
    const abs = runHeading < 0 ? -runHeading : runHeading;
    if (abs >= CLEAR_BEND) bends.push({ startS: runStart, endS: atS, heading: runHeading });
    runHeading = 0;
    runSign = 0;
  };
  for (let s = 1_000; s <= endS; s += 1_000) {
    const k = world.sampleRoad(s).curvatureMilliDegPerM;
    const sign = k > 40 ? 1 : k < -40 ? -1 : 0;
    if (sign === 0) {
      if (runSign !== 0) closeRun(s);
    } else if (runSign === 0) {
      runStart = s;
      runSign = sign;
      runHeading = k;
    } else if (sign !== runSign) {
      closeRun(s);
      runStart = s;
      runSign = sign;
      runHeading = k;
    } else {
      runHeading += k;
    }
  }
  if (runSign !== 0) closeRun(endS);
  return bends;
}

describe("road sampling", () => {
  it("keeps chunk joins continuous in pose, tangent, height, surface and bank", () => {
    const world = createWorld(1234, SIM_VERSION);
    for (let i = 1; i <= 24; i += 1) {
      const join = i * CHUNK_LENGTH_MM;
      const before = world.sampleRoad(join - 1);
      const at = world.sampleRoad(join);
      const after = world.sampleRoad(join + 1);
      expect(Math.abs(at.xMm - before.xMm)).toBeLessThan(2_000);
      expect(Math.abs(at.zMm - before.zMm)).toBeLessThan(2_000);
      expect(at.heightMm).toBe(at.yMm);
      expect(after.sMm).toBe(join + 1);
      const left = world.chunksAround(join - 1, 0, 0)[0];
      const right = world.chunksAround(join, 0, 0)[0];
      const end = left?.samples[left.samples.length - 1];
      const start = right?.samples[0];
      expect(end).toBeDefined();
      expect(start).toBeDefined();
      expect(end?.xMm).toBe(start?.xMm);
      expect(end?.zMm).toBe(start?.zMm);
      expect(end?.yMm).toBe(start?.yMm);
      expect(end?.tangentMilliDeg).toBe(start?.tangentMilliDeg);
      expect(end?.heightMm).toBe(start?.heightMm);
      expect(end?.bankMilliDeg).toBe(start?.bankMilliDeg);
      expect(end?.surface).toBe(start?.surface);
      expect(end?.curvatureMilliDegPerM).toBe(start?.curvatureMilliDegPerM);
      expect(end?.wallSide).toBe(start?.wallSide);
      expect(end?.seaSide).toBe(start?.seaSide);
    }
  });

  it("publishes a bending cliff centreline with a constant wall and sea side", () => {
    const world = createWorld(424242, SIM_VERSION);
    const start = world.sampleRoad(0);
    for (let s = 8_000; s <= 240_000; s += 4_000) {
      const sample = world.sampleRoad(s);
      expect(sample.wallSide).toBe(start.wallSide);
      expect(sample.seaSide).toBe(start.seaSide);
      expect(sample.seaSide).toBe(-sample.wallSide);
    }
    const bends = clearBends(424242, 400_000);
    expect(bends.length).toBeGreaterThan(1);
    expect(Math.abs(bends[0]?.heading ?? 0)).toBeGreaterThanOrEqual(CLEAR_BEND);
  });

  it("spaces clear heading-change bends and includes S-bends and hairpins", () => {
    for (const seed of [1, 2, 3, 7, 15, 42, 99, 424242]) {
      const bends = clearBends(seed, 3_200_000);
      expect(bends.length).toBeGreaterThan(12);
      const starts: number[] = [];
      let linkedS = 0;
      let hairpins = 0;
      let longestStraight = bends[0]?.startS ?? 0;
      for (let i = 0; i < bends.length; i += 1) {
        const bend = bends[i];
        if (!bend) continue;
        const abs = bend.heading < 0 ? -bend.heading : bend.heading;
        expect(abs).toBeGreaterThanOrEqual(CLEAR_BEND);
        if (abs >= HAIRPIN) hairpins += 1;
        const next = bends[i + 1];
        if (!next) continue;
        starts.push(next.startS - bend.startS);
        const gap = next.startS - bend.endS;
        if (gap > longestStraight) longestStraight = gap;
        const nextAbs = next.heading < 0 ? -next.heading : next.heading;
        if (
          bend.heading * next.heading < 0 &&
          abs >= 50_000 &&
          abs <= 90_000 &&
          nextAbs >= 50_000 &&
          nextAbs <= 90_000
        ) {
          linkedS += 1;
        }
      }
      starts.sort((a, b) => a - b);
      const median = starts[(starts.length / 2) | 0] ?? 0;
      const medianS = median / SPEED_MM_PER_S;
      expect(medianS).toBeGreaterThan(3.4);
      expect(medianS).toBeLessThan(6.6);
      expect(longestStraight / SPEED_MM_PER_S).toBeLessThan(4.6);
      expect(linkedS).toBeGreaterThan(1);
      expect(hairpins).toBeGreaterThan(0);
    }
  });

  it("samples absolute route s and ignores any visual rebase", () => {
    const world = createWorld(8, SIM_VERSION);
    const a = world.sampleRoad(1_000_000);
    const b = world.sampleRoad(1_000_000);
    expect(a).toEqual(b);
    expect(a.sMm).toBe(1_000_000);
  });
});
