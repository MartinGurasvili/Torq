import { describe, expect, it } from "vitest";
import { SURFACES } from "@/game/definitions";
import { SIM_VERSION, createInitialState, createWorld, step, type SimState, type WorldView } from "@/game/sim";

function kmh(speedMmPerTick: number): number {
  return Math.round((speedMmPerTick * 60 * 3600) / 1_000_000);
}

function wallSteer(world: WorldView, state: SimState, outward: boolean): number {
  const wall = world.sampleRoad(state.vehicle.sMm).wallSide;
  return outward ? wall * 100 : -wall * 100;
}

describe("gradual speed", () => {
  it("does not jump speed when entering or leaving the shoulder", () => {
    const world = createWorld(15, SIM_VERSION);
    let state = createInitialState({ seed: 15, simVersion: SIM_VERSION });
    for (let i = 0; i < 180; i += 1) {
      state = step(state, { steer: 0, brake: 0 }, world);
    }
    expect(kmh(state.vehicle.speedMmPerTick)).toBeGreaterThanOrEqual(88);

    const drops: number[] = [];
    let reachedShoulder = false;
    for (let i = 0; i < 240 && !state.vehicle.crashed; i += 1) {
      const before = state.vehicle.speedMmPerTick;
      const sampleNow = world.sampleRoad(state.vehicle.sMm);
      const alreadyShoulder = Math.abs(state.vehicle.lateralMm) > sampleNow.halfWidthMm;
      state = step(state, { steer: alreadyShoulder ? 0 : wallSteer(world, state, true), brake: 0 }, world);
      const sample = world.sampleRoad(state.vehicle.sMm);
      if (Math.abs(state.vehicle.lateralMm) > sample.halfWidthMm) {
        reachedShoulder = true;
        drops.push(before - state.vehicle.speedMmPerTick);
        if (state.vehicle.speedMmPerTick <= SURFACES.tarmac.shoulderTopSpeedMmPerTick + 8) break;
      }
    }
    expect(reachedShoulder).toBe(true);
    expect(state.vehicle.crashed).toBe(false);
    expect(Math.max(...drops, 0)).toBeLessThanOrEqual(8);
    expect(kmh(state.vehicle.speedMmPerTick)).toBeGreaterThan(40);
    expect(kmh(state.vehicle.speedMmPerTick)).toBeLessThan(70);

    const rises: number[] = [];
    for (let i = 0; i < 240 && !state.vehicle.crashed; i += 1) {
      const before = state.vehicle.speedMmPerTick;
      state = step(state, { steer: wallSteer(world, state, false), brake: 0 }, world);
      rises.push(state.vehicle.speedMmPerTick - before);
      const sample = world.sampleRoad(state.vehicle.sMm);
      if (Math.abs(state.vehicle.lateralMm) <= sample.halfWidthMm && state.vehicle.speedMmPerTick >= 400) {
        break;
      }
    }
    expect(state.vehicle.crashed).toBe(false);
    expect(Math.max(...rises, 0)).toBeLessThanOrEqual(6);
  });

  it("bleeds speed gradually across a surface change", () => {
    const world = createWorld(7, SIM_VERSION);
    let state = createInitialState({ seed: 7, simVersion: SIM_VERSION });
    let sawChange = false;
    let maxDrop = 0;
    for (let i = 0; i < 2_400 && !state.vehicle.crashed; i += 1) {
      const beforeSurface = state.surface;
      const beforeSpeed = state.vehicle.speedMmPerTick;
      const sample = world.sampleRoad(state.vehicle.sMm);
      const curve = (sample.curvatureMilliDegPerM / 28) | 0;
      const centre = ((-state.vehicle.lateralMm / 16) | 0);
      let steer = curve + centre;
      if (steer > 100) steer = 100;
      if (steer < -100) steer = -100;
      state = step(state, { steer, brake: 0 }, world);
      if (state.surface !== beforeSurface) {
        sawChange = true;
        maxDrop = Math.max(maxDrop, beforeSpeed - state.vehicle.speedMmPerTick);
      }
    }
    expect(sawChange).toBe(true);
    expect(maxDrop).toBeLessThanOrEqual(8);
  });

  it("does not stall at speed 0 on a mud or gravel shoulder", () => {
    const world = createWorld(15, SIM_VERSION);
    let state = createInitialState({ seed: 15, simVersion: SIM_VERSION });
    for (let i = 0; i < 8_000 && state.vehicle.sMm < 5_200_000 && !state.vehicle.crashed; i += 1) {
      const sample = world.sampleRoad(state.vehicle.sMm);
      const warning = state.hazards.find((hazard) => hazard.warning);
      let target = warning?.escapeLateralMm ?? 0;
      if (Math.abs(target) > sample.halfWidthMm && target * sample.seaSide > 0) {
        target = sample.wallSide * (sample.halfWidthMm - 200);
      }
      const curve = (sample.curvatureMilliDegPerM / 28) | 0;
      const centre = ((target - state.vehicle.lateralMm) / (warning ? 8 : 16)) | 0;
      let steer = curve + centre + (((-state.vehicle.headingMilliDeg) / 30) | 0);
      if (state.vehicle.lateralMm * sample.seaSide > sample.halfWidthMm - 1_400 && steer * sample.seaSide > 0) {
        steer = -sample.seaSide * 80;
      }
      if (steer > 100) steer = 100;
      if (steer < -100) steer = -100;
      state = step(state, { steer, brake: 0 }, world);
      if (!state.vehicle.crashed && (state.surface === "mud" || state.surface === "gravel")) {
        expect(state.vehicle.speedMmPerTick).toBeGreaterThan(0);
      }
    }
    expect(state.vehicle.crashed).toBe(false);
    expect(state.vehicle.speedMmPerTick).toBeGreaterThan(0);
  });
});
