import { expect, it } from "vitest";
import { createWorld, createInitialState, step, SIM_VERSION } from "@/game/sim";
import { orbitBlend } from "@/game/host/introCountdown";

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
  expect(villageAt(90000, "highlands")).toBe(true);
  expect(villageAt(200000, "highlands")).toBe(false);
  expect(villageAt(90000, "alpine")).toBe(false);
});
