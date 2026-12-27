import { expect, it } from "vitest";
import { captureDriveInput } from "@/game/host/captureDrive";
import {
  CHECKPOINT_MM, EXPEDITION_4X4, INTRO_HANDOVER_TICK, isPassSeed, passSeed, RESTART_STATION_MM, ROLL_IN_LIMIT_MM, SNOWLINE_MM,
} from "@/game/definitions";
import { createInitialState, createWorld, introDriveInput, SIM_VERSION, speedGrade, step, type SimState, type WorldView } from "@/game/sim";
import { TUNNEL_SHOULDER_MM, TUNNEL_TAPER_MM, tunnelsBetween } from "@/game/sim/tunnels";
import { worldInternals } from "@/game/sim/world";

const VARIATIONS = [0, 1, 2, 3, 77, 1_024, 2_731, 4_095];
const worldFor = (seed: number) => createWorld(seed, SIM_VERSION);

it("varies tunnels and hazards between runs on the same surveyed road", () => {
  const layouts = new Set<string>();
  const base = worldFor(passSeed(0));
  for (const variation of VARIATIONS) {
    const seed = passSeed(variation);
    expect(isPassSeed(seed)).toBe(true);
    const world = worldFor(seed);
    for (const s of [0, 500_000, 1_700_000, 6_400_000]) {
      const { xMm, yMm, zMm, tangentMilliDeg } = world.sampleRoad(s);
      expect(base.sampleRoad(s)).toMatchObject({ xMm, yMm, zMm, tangentMilliDeg });
    }
    expect(tunnelsBetween(seed, 0, 12_000_000)).toEqual(tunnelsBetween(seed, 0, 12_000_000));
    layouts.add(JSON.stringify([tunnelsBetween(seed, 0, 6_000_000), worldInternals(world).hazards.map((h) => [h.kind, h.sMm, h.lateralMm])]));
  }
  expect(layouts.size).toBe(VARIATIONS.length);
  expect(isPassSeed(424242)).toBe(false);
  expect(tunnelsBetween(424242, 0, 12_000_000)).toEqual([]);
});

it("moves the cliff to the other side underground and narrows the shoulder before each portal", () => {
  for (const variation of VARIATIONS) {
    const seed = passSeed(variation);
    const world = worldFor(seed);
    const tunnels = tunnelsBetween(seed, 0, 12_000_000);
    expect(tunnels.length).toBeGreaterThan(3);
    expect(tunnels[0]!.startMm - TUNNEL_TAPER_MM).toBeGreaterThan(RESTART_STATION_MM + INTRO_HANDOVER_TICK * 602);
    expect(tunnels[0]!.startMm).toBeGreaterThan(ROLL_IN_LIMIT_MM + 440_000);
    for (const { startMm, endMm, midMm } of tunnels) {
      const before = world.sampleRoad(startMm - 60_000), after = world.sampleRoad(endMm + 60_000);
      expect(after.wallSide).toBe(-before.wallSide);
      expect(after.seaSide).toBe(before.wallSide);
      expect(world.sampleRoad(midMm - 2_000).wallSide).toBe(before.wallSide);
      expect(world.sampleRoad(midMm)).toMatchObject({ tunnel: true, shoulderMm: TUNNEL_SHOULDER_MM, wallSide: after.wallSide });
      expect(before.tunnel || after.tunnel).toBe(false);
      let previous = world.sampleRoad(startMm - TUNNEL_TAPER_MM - 1_000).shoulderMm;
      for (let s = startMm - TUNNEL_TAPER_MM; s <= startMm; s += 1_000) {
        const { shoulderMm } = world.sampleRoad(s);
        expect(shoulderMm).toBeLessThanOrEqual(previous);
        expect(previous - shoulderMm).toBeLessThan(400);
        previous = shoulderMm;
      }
    }
    world.sampleRoad(12_000_000);
    for (const hazard of worldInternals(world).hazards) {
      expect(tunnelsBetween(seed, hazard.sMm - 60_000, hazard.sMm + 60_000)).toEqual([]);
      if (hazard.kind === "tree") expect(Math.sign(hazard.lateralMm)).toBe(world.sampleRoad(hazard.sMm).wallSide);
    }
  }
});

it("treats both tunnel walls as solid and does not drop the car off a side that changed", () => {
  const seed = passSeed(3), world = worldFor(seed);
  const { midMm } = tunnelsBetween(seed, 0, 3_000_000)[0]!;
  const initial = createInitialState({ seed, simVersion: SIM_VERSION });
  for (const side of [-1, 1]) {
    const at = (lateralMm: number) => step({ ...initial, tick: 900, vehicle: { ...initial.vehicle, sMm: midMm - 500, lateralMm, speedMmPerTick: 417 } },
      { steer: 0, brake: 0 }, world).vehicle;
    const half = world.sampleRoad(midMm).halfWidthMm - EXPEDITION_4X4.halfWidthMm;
    expect(at(side * (half + TUNNEL_SHOULDER_MM - 50)).crashed).toBe(false);
    expect(at(side * (half + TUNNEL_SHOULDER_MM + 50)).crashReason).toBe("corridor");
  }
});

it("slides past a released turn and brakes for longer on snow, but not inside a tunnel", () => {
  const seed = passSeed(3), world = worldFor(seed);
  const initial = createInitialState({ seed, simVersion: SIM_VERSION });
  const { midMm } = tunnelsBetween(seed, 0, 3_000_000)[0]!;
  function drive(highWaterMm: number, sMm: number) {
    let state: SimState = { ...initial, tick: 900, vehicle: { ...initial.vehicle, highWaterMm, sMm, speedMmPerTick: 454 } };
    for (let i = 0; i < 18; i++) state = step(state, { steer: 100, brake: 0 }, world);
    const released = state.vehicle.lateralMm;
    let settled = 0;
    while (state.vehicle.slideMmPerTick > 2 && settled < 200) {
      state = step(state, { steer: -state.vehicle.headingMilliDeg > 0 ? 100 : -100, brake: 0 }, world);
      settled++;
    }
    let braking: SimState = { ...initial, tick: 900, vehicle: { ...initial.vehicle, highWaterMm, sMm, speedMmPerTick: 454 } };
    for (let i = 0; i < 20; i++) braking = step(braking, { steer: 0, brake: 100 }, world);
    return { released, settled, speed: braking.vehicle.speedMmPerTick };
  }
  const dry = drive(SNOWLINE_MM - 100_000, 1_100_000), snow = drive(SNOWLINE_MM + 400_000, 1_100_000);
  expect(snow.released).toBeLessThan(dry.released);
  expect(snow.settled).toBeGreaterThan(dry.settled);
  expect(snow.speed).toBeGreaterThan(dry.speed + 60);
  const shelteredSnow = drive(SNOWLINE_MM + 400_000, midMm);
  // Only the speed tier differs underground.
  expect(shelteredSnow.settled).toBe(drive(SNOWLINE_MM - 100_000, midMm).settled);
  expect(shelteredSnow.speed).toBeLessThan(snow.speed - 40);
});

it("restarts at the 5% checkpoint a grade down and stays there as checkpoints pass", () => {
  const seed = passSeed(9);
  const state = createInitialState({ seed, simVersion: SIM_VERSION, restartGrade: 2 });
  expect(state.vehicle).toMatchObject({ sMm: RESTART_STATION_MM, highWaterMm: CHECKPOINT_MM[0], speedMmPerTick: 417 + 74 });
  const grades = CHECKPOINT_MM.map((highWaterMm) => speedGrade({ ...state, vehicle: { ...state.vehicle, highWaterMm } }));
  expect(grades).toEqual([2, 2, 2, 3, 4]);
  expect(speedGrade({ ...state, restartGrade: null })).toBe(1);
  expect(() => createInitialState({ seed: 7, simVersion: SIM_VERSION, restartGrade: 1 })).toThrow();
  expect(() => createInitialState({ seed, simVersion: SIM_VERSION, restartGrade: 9 })).toThrow();
});

function run(state: SimState, world: WorldView) {
  while (state.tick < INTRO_HANDOVER_TICK) state = step(state, introDriveInput(state, world), world);
  const handover = state;
  while (!state.vehicle.crashed && state.vehicle.highWaterMm < CHECKPOINT_MM[4] && state.tick < 50_000) {
    state = step(state, captureDriveInput(state, world), world);
  }
  return { state, handover };
}

it.each(VARIATIONS)("keeps an open line from the start and from every restart grade in variation %i", (variation) => {
  const seed = passSeed(variation), world = worldFor(seed);
  for (const restartGrade of [null, 0, 4]) {
    const { state, handover } = run(createInitialState({ seed, simVersion: SIM_VERSION, startMm: restartGrade === null ? 380_000 : undefined, restartGrade }), world);
    expect(handover.vehicle.crashed).toBe(false);
    expect(handover.vehicle.highWaterMm).toBe(restartGrade === null ? 0 : CHECKPOINT_MM[0]);
    expect(state.vehicle.crashReason, `grade ${restartGrade}; station ${state.vehicle.sMm}; lateral ${state.vehicle.lateralMm}`).toBeNull();
    expect(state.vehicle.highWaterMm).toBeGreaterThanOrEqual(CHECKPOINT_MM[4]);
  }
});

it.each([325_000, ROLL_IN_LIMIT_MM])("opens at 100 km/h with traffic within six seconds of handover from %i", startMm => {
  const seed = passSeed(7), world = worldFor(seed);
  let state = createInitialState({ seed, simVersion: SIM_VERSION, startMm });
  expect(Math.round(state.vehicle.speedMmPerTick * 0.216)).toBe(100);
  while (state.tick < INTRO_HANDOVER_TICK) state = step(state, introDriveInput(state, world), world);
  expect(state.vehicle.highWaterMm).toBe(0);
  expect(state.vehicle.crashed).toBe(false);
  const arrivals = new Set<number>();
  for (let tick = 0; tick < 360; tick++) {
    state = step(state, captureDriveInput(state, world), world);
    for (const car of state.traffic) if (car.sMm - state.vehicle.sMm < 80_000) arrivals.add(car.id);
  }
  expect(arrivals.size).toBeGreaterThanOrEqual(1);
  expect(state.vehicle.crashed).toBe(false);
});
