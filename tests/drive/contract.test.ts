import { describe, expect, it } from "vitest";
import { CHECKPOINT_MM, CHUNK_LENGTH_MM, EXPEDITION_4X4, SIM_VERSION, TICK_HZ } from "@/game/definitions";
import {
  INTRO_HANDOVER_TICK,
  createInitialState,
  createWorld,
  creditedDistanceMm,
  interpolate,
  introDriveInput,
  replayChunk,
  sampleCliffRoad,
  step,
} from "@/game/sim";

describe("sim public contract", () => {
  it("exports the shop version, 60 Hz clock and chunk length", () => {
    expect(SIM_VERSION).toBe("torq-sim-3");
    expect(TICK_HZ).toBe(60);
    expect(CHUNK_LENGTH_MM).toBe(128_000);
    expect(CHECKPOINT_MM).toEqual([500_000, 1_500_000, 3_000_000, 5_000_000, 10_000_000]);
    expect(EXPEDITION_4X4.widthMm).toBeGreaterThan(0);
  });

  it("creates matching world and spawn state", () => {
    const world = createWorld(7, SIM_VERSION);
    const state = createInitialState({ seed: 7, simVersion: SIM_VERSION });
    expect(world.seed).toBe(7);
    expect(state.tick).toBe(0);
    expect(state.vehicle.sMm).toBe(0);
    expect(state.vehicle.highWaterMm).toBe(0);
    expect(creditedDistanceMm(state)).toBe(0);
    const sample = world.sampleRoad(0);
    expect(sample.sMm).toBe(0);
    expect(sample.biome).toBe("highlands");
    expect(sample.wallSide === 1 || sample.wallSide === -1).toBe(true);
    expect(sample.seaSide).toBe(-sample.wallSide);
    expect(sampleCliffRoad(world, 80_000).curvatureMilliDegPerM).not.toBe(0);
    expect(INTRO_HANDOVER_TICK).toBe(180);
    const intro = introDriveInput(state, world);
    expect(intro.steer).toBeGreaterThanOrEqual(-100);
    expect(intro.steer).toBeLessThanOrEqual(100);
  });

  it("steps with shop steer and brake ranges", () => {
    const world = createWorld(11, SIM_VERSION);
    const state = createInitialState({ seed: 11, simVersion: SIM_VERSION });
    const next = step(state, { steer: -100, brake: 0 }, world);
    expect(next.tick).toBe(1);
    expect(next.vehicle.sMm).toBeGreaterThan(0);
    expect(next.vehicle.lateralMm).toBeLessThanOrEqual(0);
    const pose = interpolate(state, next, 0.5);
    expect(pose.sMm).toBeGreaterThan(0);
  });

  it("replays a chunk through the public replayChunk signature", () => {
    const world = createWorld(3, SIM_VERSION);
    const state = createInitialState({ seed: 3, simVersion: SIM_VERSION });
    const replayed = replayChunk(state, world, {
      firstTick: 0,
      lastTick: 60,
      changes: [{ tick: 0, steer: 0, brake: 0 }],
      pauses: [],
    });
    expect(replayed.result.ok).toBe(true);
    expect(replayed.result.verifiedTick).toBe(60);
    expect(replayed.state.tick).toBe(60);
  });
});
