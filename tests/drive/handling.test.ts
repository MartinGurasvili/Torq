import { describe, expect, it } from "vitest";
import { OPENING_CLEAR_MM, OPENING_TRAFFIC_MM, SIM_VERSION, SURFACES } from "@/game/definitions";
import { createInitialState, createWorld, step, type SimInput, type SimState, type WorldView } from "@/game/sim";
import { worldInternals } from "@/game/sim/world";

const TAP_MS = [100, 400, 1_000] as const;
const SEEDS = [1, 7, 15, 42, 99, 424242] as const;

function ticksForMs(ms: number): number {
  return ((ms * 60) / 1_000) | 0;
}

function boot(seed: number): { world: WorldView; state: SimState } {
  return {
    world: createWorld(seed, SIM_VERSION),
    state: createInitialState({ seed, simVersion: SIM_VERSION }),
  };
}

function hold(
  world: WorldView,
  state: SimState,
  input: SimInput,
  ticks: number,
): SimState {
  let next = state;
  for (let i = 0; i < ticks && !next.vehicle.crashed; i += 1) {
    next = step(next, input, world);
  }
  return next;
}

function followCentre(world: WorldView, state: SimState): SimInput {
  const sample = world.sampleRoad(state.vehicle.sMm);
  const steer =
    ((sample.curvatureMilliDegPerM / 28) | 0) +
    (((-state.vehicle.lateralMm) / 16) | 0) +
    (((-state.vehicle.headingMilliDeg) / 30) | 0);
  return { steer: Math.max(-100, Math.min(100, steer)), brake: 0 };
}

function reachSpeed(world: WorldView, state: SimState): SimState {
  let next = state;
  for (let i = 0; i < 180 && !next.vehicle.crashed; i += 1) {
    next = step(next, followCentre(world, next), world);
  }
  return next;
}

describe("drive handling", () => {
  it("ramps heading in and self-centres after release", () => {
    const { world, state } = boot(15);
    const afterOne = step(state, { steer: -100, brake: 0 }, world);
    expect(afterOne.vehicle.headingMilliDeg).toBeLessThan(0);
    expect(afterOne.vehicle.headingMilliDeg).toBeGreaterThan(-1_000);
    const held = hold(world, state, { steer: -100, brake: 0 }, 12);
    expect(held.vehicle.headingMilliDeg).toBeLessThan(afterOne.vehicle.headingMilliDeg);
    const released = hold(world, held, { steer: 0, brake: 0 }, 24);
    expect(Math.abs(released.vehicle.headingMilliDeg)).toBeLessThan(
      Math.abs(held.vehicle.headingMilliDeg),
    );
    expect(released.vehicle.crashed).toBe(false);
  });

  it("treats a short tap as a small lane correction from the start and at speed", () => {
    for (const seed of SEEDS) {
      for (const fromSpeed of [false, true]) {
        const { world, state: spawned } = boot(seed);
        const start = fromSpeed ? reachSpeed(world, spawned) : spawned;
        expect(start.vehicle.crashed).toBe(false);
        const wall = world.sampleRoad(start.vehicle.sMm).wallSide;
        const tapped = hold(world, start, { steer: wall * 100, brake: 0 }, ticksForMs(100));
        const moved = Math.abs(tapped.vehicle.lateralMm - start.vehicle.lateralMm);
        expect(tapped.vehicle.crashed).toBe(false);
        expect(moved).toBeGreaterThan(20);
        expect(moved).toBeLessThan(800);
        const held = hold(world, start, { steer: wall * 100, brake: 0 }, ticksForMs(400));
        expect(Math.abs(held.vehicle.lateralMm - start.vehicle.lateralMm)).toBeGreaterThan(moved);
      }
    }
  });

  it("survives 100, 400 and 1000 ms Left holds from the start and at speed", () => {
    for (const seed of SEEDS) {
      for (const ms of TAP_MS) {
        for (const fromSpeed of [false, true]) {
          const { world, state: spawned } = boot(seed);
          const start = fromSpeed ? reachSpeed(world, spawned) : spawned;
          const wall = world.sampleRoad(start.vehicle.sMm).wallSide;
          const held = hold(world, start, { steer: wall * 100, brake: 0 }, ticksForMs(ms));
          expect(held.vehicle.crashed).toBe(false);
          expect(held.vehicle.sMm).toBeGreaterThan(start.vehicle.sMm);
          if (ms === 400 && !fromSpeed) {
            expect(held.vehicle.sMm).toBeGreaterThan(3_000);
            expect(held.vehicle.sMm).toBeLessThan(20_000);
          }
        }
      }
    }
  });

  it("slows on the shoulder and recovers to the tarmac", () => {
    const { world, state } = boot(15);
    let next = reachSpeed(world, state);
    const tarmacSpeed = next.vehicle.speedMmPerTick;
    let shoulderSpeed = tarmacSpeed;
    let reachedShoulder = false;
    const wall = world.sampleRoad(next.vehicle.sMm).wallSide;
    for (let i = 0; i < 240 && !next.vehicle.crashed; i += 1) {
      next = step(next, { steer: wall * 100, brake: 0 }, world);
      const sample = world.sampleRoad(next.vehicle.sMm);
      if (Math.abs(next.vehicle.lateralMm) > sample.halfWidthMm) {
        reachedShoulder = true;
        break;
      }
    }
    expect(reachedShoulder).toBe(true);
    for (let i = 0; i < 90 && !next.vehicle.crashed; i += 1) {
      next = step(next, { steer: 0, brake: 0 }, world);
    }
    shoulderSpeed = next.vehicle.speedMmPerTick;
    expect(next.vehicle.crashed).toBe(false);
    expect(shoulderSpeed).toBeLessThan(tarmacSpeed);
    expect(shoulderSpeed).toBeLessThanOrEqual(SURFACES.tarmac.shoulderTopSpeedMmPerTick + 12);

    for (let i = 0; i < 240 && !next.vehicle.crashed; i += 1) {
      next = step(next, { steer: -wall * 100, brake: 0 }, world);
      const sample = world.sampleRoad(next.vehicle.sMm);
      if (Math.abs(next.vehicle.lateralMm) <= sample.halfWidthMm) break;
    }
    const recovered = world.sampleRoad(next.vehicle.sMm);
    expect(next.vehicle.crashed).toBe(false);
    expect(Math.abs(next.vehicle.lateralMm)).toBeLessThanOrEqual(recovered.halfWidthMm);
  });

  it("keeps a hazard-free opening stretch", () => {
    for (const seed of SEEDS) {
      const world = createWorld(seed, SIM_VERSION);
      const internal = worldInternals(world);
      internal.ensureThroughS(OPENING_TRAFFIC_MM);
      expect(internal.hazards.every((hazard) => hazard.sMm >= OPENING_CLEAR_MM)).toBe(true);
      expect(internal.traffic.every((actor) => actor.spawnSMm >= OPENING_TRAFFIC_MM)).toBe(true);
    }
  });
});
