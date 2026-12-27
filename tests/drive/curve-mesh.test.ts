import { describe, expect, it } from "vitest";
import type { RoadSample, WorldView } from "@/contracts/sim";
import {
  clampInsideLateralMm,
  curveRadiusMm,
  meshLateralMm,
  roadStations,
  stationStepMm,
} from "@/game/render/curveMesh";
import { roadPoint } from "@/game/render/roadFrame";

function hairpinWorld(radiusM: number, turn: 1 | -1): WorldView {
  const curvature = Math.round(turn * (180 / Math.PI) * (1000 / radiusM));
  const halfWidthMm = 3_800;
  const sampleAt = (sMm: number): RoadSample => {
    const s = Math.max(0, sMm);
    const heading = turn * (s / 1000 / radiusM);
    const xMm = Math.round(turn * radiusM * 1000 * (1 - Math.cos(Math.abs(heading))));
    const zMm = Math.round(radiusM * 1000 * Math.sin(Math.abs(heading)));
    return {
      sMm: s,
      xMm,
      yMm: 0,
      zMm,
      tangentMilliDeg: Math.round(((heading * 180) / Math.PI) * 1000),
      heightMm: 0,
      bankMilliDeg: 0,
      halfWidthMm,
      surface: "tarmac",
      biome: "highlands",
      curvatureMilliDegPerM: curvature,
      wallSide: 1,
      seaSide: -1,
      shoulderMm: 3_400,
      tunnel: false,
    };
  };
  return {
    seed: 1,
    simVersion: "torq-sim-3",
    sampleRoad: sampleAt,
    chunksAround: () => [],
  };
}

describe("tight curve mesh", () => {
  it("shortens stations on a hairpin and keeps the inside cliff inside the curve radius", () => {
    const radiusM = 16;
    const world = hairpinWorld(radiusM, -1);
    const curvature = world.sampleRoad(20_000).curvatureMilliDegPerM;
    expect(stationStepMm(curvature, 1_500, 450)).toBeLessThan(1_500);
    const stations = roadStations(world, 0, 40_000, 1_500, 450);
    expect(stations.length).toBeGreaterThan(40_000 / 1_500);

    const radiusMm = curveRadiusMm(curvature);
    const cliffLat = meshLateralMm(world, 20_000, 15_200, "cliff");
    expect(Math.abs(cliffLat)).toBeLessThan(radiusMm);
    expect(clampInsideLateralMm(15_200, curvature, 3_800, "cliff")).toBe(cliffLat);

    const inside = roadPoint(world, 20_000, cliffLat);
    const centre = roadPoint(world, 20_000, 0);
    const nextInside = roadPoint(world, 20_450, meshLateralMm(world, 20_450, 15_200, "cliff"));
    const nextCentre = roadPoint(world, 20_450, 0);
    const span = Math.hypot(nextInside.x - inside.x, nextInside.z - inside.z);
    const centreSpan = Math.hypot(nextCentre.x - centre.x, nextCentre.z - centre.z);
    expect(span).toBeGreaterThan(0.05);
    expect(span).toBeLessThan(centreSpan + 0.2);
  });

  it("leaves a gentle bend unclamped", () => {
    expect(clampInsideLateralMm(-15_200, 200, 3_800, "cliff")).toBe(-15_200);
    expect(stationStepMm(200, 1_000, 400)).toBe(1_000);
  });
});
