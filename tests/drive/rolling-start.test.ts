import { expect, it } from "vitest";
import { createInitialState, createWorld, SIM_VERSION, replayChunk, step } from "@/game/sim";
import { INTRO_HANDOVER_TICK } from "@/game/definitions";

it("keeps the fly-by station but credits neither it nor the countdown", () => {
  const seed = 710042;
  const world = createWorld(seed, SIM_VERSION);
  const initial = createInitialState({ seed, simVersion: SIM_VERSION, startMm: 157321 });
  expect(world.sampleRoad(110000).curvatureMilliDegPerM).toBe(-340);
  expect(world.sampleRoad(240000).curvatureMilliDegPerM).toBe(0);
  expect(initial.vehicle.sMm).toBe(157321);
  const chunk = { firstTick: 0, lastTick: INTRO_HANDOVER_TICK, changes: [{ tick: 0, steer: 0, brake: 0 }], pauses: [] };
  const { state, result } = replayChunk(initial, world, chunk);
  expect(result.ok).toBe(true);
  expect(state.vehicle.sMm).toBeGreaterThan(157321);
  expect(result.highWaterMm).toBe(0);
  const player = step(state, { steer: 0, brake: 0 }, world);
  expect(player.vehicle.highWaterMm).toBe(player.vehicle.sMm - state.vehicle.sMm);
});
