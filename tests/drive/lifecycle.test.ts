import { expect, it } from "vitest";
import { createWorld, createInitialState, step, SIM_VERSION } from "@/game/sim";
import { orbitBlend, previewStation, previewPose } from "@/game/host/introCountdown";

it("finishes the orbit smoothly before handing off to the countdown", () => {
  expect(orbitBlend(0)).toBe(1);
  expect(orbitBlend(900)).toBeCloseTo(0.5);
  expect(orbitBlend(1810)).toBe(0);
});

it.each([1, 42, 424242])("steers symmetrically on both bends for seed %i", seed => {
  const world = createWorld(seed, SIM_VERSION);
  for (const side of [-1, 1]) {
    let s = 0;
    while (s < 3000000 && world.sampleRoad(s).curvatureMilliDegPerM * side < 300) s += 1000;
    expect(s).toBeLessThan(3000000);
    function drive(steer: number) {
      let state = createInitialState({ seed, simVersion: SIM_VERSION });
      state.vehicle.sMm = s;
      state.vehicle.speedMmPerTick = 340;
      for (let i = 0; i < 15; i++) state = step(state, { steer, brake: 0 }, world);
      return state.vehicle.lateralMm;
    }
    expect(drive(0)).toBe(0);
    expect(drive(100)).toBeGreaterThan(0);
    expect(drive(100) + drive(-100)).toBe(0);
  }
});

it("unwinds a held turn faster when counter-steering", () => {
  const world = createWorld(42, SIM_VERSION);
  const state = createInitialState({ seed: 42, simVersion: SIM_VERSION });
  state.vehicle.headingMilliDeg = 4800;
  const opposite = step(state, { steer: -100, brake: 0 }, world);
  const same = step(state, { steer: 100, brake: 0 }, world);
  expect(4800 - opposite.vehicle.headingMilliDeg).toBeGreaterThan(same.vehicle.headingMilliDeg - 4800);
});

it("draws the actual route ahead and groups villages away from high alpine rock", async () => {
  const { routeTrace, villageAt } = await import("@/game/render/routeDetail");
  const world = createWorld(42, SIM_VERSION);
  expect(routeTrace(world, 0).startsWith("M60 90")).toBe(true);
  expect(routeTrace(world, 0)).not.toBe(routeTrace(world, 250000));
  const highlands = { ...world, sampleRoad: (s: number) => ({ ...world.sampleRoad(s), biome: "highlands" as const }) };
  const alpine = { ...world, sampleRoad: (s: number) => ({ ...world.sampleRoad(s), biome: "alpine" as const }) };
  expect(villageAt(highlands, 90000)).toBe(true);
  expect(villageAt(highlands, 200000)).toBe(false);
  expect(villageAt(alpine, 90000)).toBe(false);
});

it("drives through successive preview laps and centres the car at handover", () => {
  let previous = previewStation(0), laps = 0;
  const steering = new Set<number>();
  for (let step = 1; step <= 2000; step++) {
    const station = previewStation(step * 1000);
    if (station < previous) laps++;
    else expect(station - previous).toBe(1000);
    const pose = previewPose(station, 1);
    steering.add(Math.sign(pose.headingMilliDeg));
    expect(Math.abs(pose.lateralMm)).toBeLessThan(900);
    previous = station;
  }
  expect(laps).toBe(2);
  expect(steering).toContain(-1);
  expect(steering).toContain(1);
  expect(Math.abs(previewPose(previous, 0).lateralMm)).toBe(0);
});
