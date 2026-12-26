import { expect, it } from "vitest";
import { PerspectiveCamera } from "three";
import { roadPoint } from "@/game/render/roadFrame";
import { roadChaseFollow, placeChaseCamera } from "@/game/render/chaseCamera";
import { winterAt, speedLens, fallAngle, powderAt } from "@/game/render/alpine";

it("deepens snow and reaches night without abrupt biome cuts", () => {
  const route = [0, 500000, 1500000, 3000000, 5000000, 10000000].map(winterAt);
  expect(route[0]!.night).toBe(0);
  expect(route.at(-1)!.night).toBe(1);
  for (const [i, value] of route.slice(1).entries()) {
    expect(value.snow).toBeGreaterThan(route[i]!.snow);
    expect(value.night).toBeGreaterThanOrEqual(route[i]!.night);
  }
});

it("widens only at speed and respects reduced motion", () => {
  expect(speedLens(0, false)).toEqual({fovBoost:0, blur:0});
  expect(speedLens(417, false).fovBoost).toBeGreaterThan(6);
  expect(speedLens(417, false).blur).toBeGreaterThan(0);
  expect(speedLens(417, true)).toEqual(speedLens(0, false));
});

it("accelerates a falling trunk, rebounds once and settles", () => {
  expect(fallAngle(-1)).toBe(0);
  expect(fallAngle(0.4)).toBeLessThan(Math.PI/4);
  expect(fallAngle(0.8)).toBeCloseTo(Math.PI/2);
  expect(fallAngle(0.9)).toBeLessThan(fallAngle(0.8));
  expect(fallAngle(1.1)).toBeCloseTo(Math.PI/2);
});

import { createWorld, SIM_VERSION, step, createInitialState } from "@/game/sim";
import { worldInternals } from "@/game/sim/world";
import { CAPE_SEED } from "@/game/definitions";

it("introduces single, escapable obstacles with more rockfall above the snowline", () => {
  const world = createWorld(CAPE_SEED, SIM_VERSION);
  world.sampleRoad(10_000_000);
  const hazards = worldInternals(world).hazards;
  const rocks = (from: number) => hazards.filter(h => h.kind === "rockfall" && h.sMm >= from && h.sMm < from + 3_000_000);
  expect(rocks(6_000_000).length).toBeGreaterThan(rocks(0).length);
  expect(hazards[0]!.kind).toBe("tree");
  for (const [i,h] of hazards.entries()) {
    expect(h.sMm - (hazards[i-1]?.sMm ?? 0)).toBeGreaterThan(110_000);
    expect(Math.abs(h.escapeLateralMm - h.lateralMm)).toBeGreaterThan(h.widthMm / 2 + 950);
  }
});

it("retains momentum under braking and loses grip above the snowline", () => {
  const world = createWorld(CAPE_SEED, SIM_VERSION);
  const initial = createInitialState({seed:CAPE_SEED, simVersion:SIM_VERSION});
  function brake(sMm: number) {
    return step({...initial, vehicle:{...initial.vehicle, sMm, speedMmPerTick:417}}, {steer:0,brake:100}, world).vehicle.speedMmPerTick;
  }
  expect(brake(8_400_000)).toBeGreaterThan(brake(0));
  expect(brake(8_400_000)).toBeLessThan(417);
});

it("keeps the centre of each tyre track clearer than the shoulders as snow accumulates", () => {
  expect(powderAt(0, 0)).toBe(0);
  expect(powderAt(8000, 0)).toBeGreaterThan(powderAt(2000, 0));
  for (const x of [0.14, 0.36, 0.64, 0.86]) {
    expect(powderAt(8000, x)).toBeLessThan(powderAt(8000, 0.5));
  }
});

it.each([[1280/720, 46], [390/844, 62]] as const)("holds chase framing without refitting at aspect %f", (aspect, base) => {
  const world = createWorld(CAPE_SEED, SIM_VERSION);
  const camera = new PerspectiveCamera(base, aspect, 0.1, 2000);
  for (const station of [0, 345000, 1550000, 5800000, 9050000]) {
    const car = roadPoint(world, station, 0);
    const aim = roadPoint(world, station + 16000, 0);
    const frame = (boost: number) => {
      camera.fov = base + boost;
      return placeChaseCamera({camera, car, headingNorm:0, crashed:false, driveLens:true,
        follow:roadChaseFollow(world, station, 0, car.curvatureMilliDegPerM),
        lookPoint:{...aim, y:aim.y+0.55}});
    };
    const slow = frame(0);
    const fast = frame(8);
    expect(slow.fullyVisible && fast.fullyVisible && fast.clearOfHud).toBe(true);
    expect(fast.widthFrac).toBeLessThan(slow.widthFrac);
  }
});

it("keeps the same Alpine traffic on fresh, streamed and fully cached runs", () => {
  const drive = (prefetchMm: number) => {
    const world = createWorld(CAPE_SEED, SIM_VERSION);
    const initial = createInitialState({seed:CAPE_SEED, simVersion:SIM_VERSION});
    let state = {...initial, tick:3000, vehicle:{...initial.vehicle, sMm:1_200_000}};
    const encounters = new Map<number, number>();
    // Exercise the traffic schedule independently of collisions with roadside obstacles.
    for (let s = 1_200_000; s < 5_500_000; s += 417) {
      world.sampleRoad(s + prefetchMm);
      state = step({...state, vehicle:{...initial.vehicle,sMm:s,speedMmPerTick:417}}, {steer:0,brake:0}, world);
      for (const car of state.traffic) {
        if (!encounters.has(car.id)) encounters.set(car.id, car.sMm - s);
      }
    }
    return [...encounters];
  };
  const fresh = drive(0);
  expect(drive(210_000)).toEqual(fresh);
  expect(drive(10_000_000)).toEqual(fresh);
  expect(fresh.length).toBeGreaterThan(2);
  for (const [,distance] of fresh) expect(distance).toBeGreaterThan(145_000);
});
