import { captureDriveInput } from "@/game/host/captureDrive";
import { expect, it } from "vitest";
import { CAPE_SEED, CHECKPOINT_MM, INTRO_HANDOVER_TICK } from "@/game/definitions";
import { createInitialState, createWorld, SIM_VERSION, step } from "@/game/sim";
import { worldInternals } from "@/game/sim/world";

const initial = createInitialState({seed: CAPE_SEED, simVersion: SIM_VERSION});
const world = createWorld(CAPE_SEED, SIM_VERSION);

it("keeps rolling under sustained braking, then accelerates when released", () => {
  let state = initial;
  for (let i = 0; i < 400; i++) state = step(state, { steer: 0, brake: 100 }, world);
  expect(state.vehicle.speedMmPerTick).toBeGreaterThan(0);
  expect(state.vehicle.speedMmPerTick).toBeLessThan(initial.vehicle.speedMmPerTick);
  expect(step(state, { steer: 0, brake: 0 }, world).vehicle.speedMmPerTick).toBeGreaterThan(state.vehicle.speedMmPerTick);
});

it("raises cruising speed at every credited tier, including on snow and ice", () => {
  const speeds = [0, ...CHECKPOINT_MM].map(highWaterMm => {
    const state = { ...initial, tick: INTRO_HANDOVER_TICK, vehicle: { ...initial.vehicle, highWaterMm, sMm: highWaterMm + 100_000 } };
    for (let i = 0; i < 160; i++) {
      const next = step(state, { steer: 0, brake: 0 }, world);
      // Isolate engine response at a fixed point from moving hazards and bends.
      state.vehicle.speedMmPerTick = next.vehicle.speedMmPerTick;
    }
    return Math.round(state.vehicle.speedMmPerTick * 0.216);
  });
  expect(speeds).toEqual([90, 98, 106, 114, 122, 130]);
});

it("increases encounter density without stacking hazards or closing summit traffic", () => {
  world.sampleRoad(10_000_000);
  const { traffic, hazards } = worldInternals(world);
  expect(hazards.filter(h => h.sMm < 3_000_000).length).toBeGreaterThan(6);
  expect(traffic.filter(t => t.spawnSMm < 5_000_000).length).toBeGreaterThan(12);
  expect(traffic.some(t => t.spawnSMm > 8_000_000)).toBe(true);
});
it("keeps an open driving line to the final discount", () => {
  let state = initial;
  const seen = new Set<number>();
  while (!state.vehicle.crashed && state.vehicle.highWaterMm < CHECKPOINT_MM[4] && state.tick < 50_000) {
    state = step(state, captureDriveInput(state, world), world);
    for (const car of state.traffic) seen.add(car.id);
  }
  expect(state.vehicle.crashReason, `station ${state.vehicle.sMm}; lateral ${state.vehicle.lateralMm}`).toBeNull();
  expect(state.vehicle.highWaterMm).toBeGreaterThanOrEqual(CHECKPOINT_MM[4]);
  expect(seen.size).toBeGreaterThan(20);
});
