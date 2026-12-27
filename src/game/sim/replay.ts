import { PATH_BUILD, SIM_VERSION } from "@/game/definitions";
import { NEUTRAL_INPUT, inputInRange } from "./input";
import { isInt } from "./math";
import { creditedDistanceMm, step } from "./step";
import type { InputChange, ReplayChunk, ReplayResult, SimInput, SimState, WorldView } from "./types";

export function replayChunk(
  state: SimState,
  world: WorldView,
  chunk: ReplayChunk,
): { state: SimState; result: ReplayResult } {
  const fail = (error: string): { state: SimState; result: ReplayResult } => ({
    state,
    result: {
      ok: false,
      verifiedTick: state.tick > 0 ? state.tick - 1 : 0,
      highWaterMm: creditedDistanceMm(state),
      crashed: state.vehicle.crashed,
      crashTick: state.vehicle.crashed ? Math.max(0, state.tick - 1) : null,
      error,
    },
  });

  if (state.simVersion !== SIM_VERSION || world.simVersion !== SIM_VERSION) {
    return fail("unknown simVersion");
  }
  if (state.pathBuild !== PATH_BUILD) {
    return fail("unknown simVersion");
  }
  if (state.seed !== world.seed) return fail("seed mismatch");
  if (!isInt(chunk.firstTick) || !isInt(chunk.lastTick) || chunk.lastTick <= chunk.firstTick) {
    return fail("invalid tick bounds");
  }
  if (chunk.firstTick !== state.tick) {
    return fail(chunk.firstTick < state.tick ? "overlapping chunk" : "tick gap");
  }
  if (!Array.isArray(chunk.changes) || !Array.isArray(chunk.pauses)) {
    return fail("invalid chunk");
  }

  let prevChangeTick = chunk.firstTick - 1;
  for (const change of chunk.changes) {
    if (!validChange(change, chunk)) return fail("invalid input change");
    if (change.tick <= prevChangeTick) return fail("unsorted input changes");
    prevChangeTick = change.tick;
  }

  const pauses = [...chunk.pauses].sort((a, b) => a.startTick - b.startTick);
  let prevPauseEnd = chunk.firstTick - 1;
  for (const pause of pauses) {
    if (!isInt(pause.startTick) || !isInt(pause.endTick) || pause.endTick < pause.startTick) {
      return fail("invalid pause");
    }
    if (pause.startTick < chunk.firstTick || pause.endTick >= chunk.lastTick) {
      return fail("pause out of range");
    }
    if (pause.startTick <= prevPauseEnd) return fail("overlapping pauses");
    prevPauseEnd = pause.endTick;
  }

  let next = cloneState(state);
  let held: SimInput = NEUTRAL_INPUT;
  let changeIndex = 0;
  let crashTick: number | null = next.vehicle.crashed ? Math.max(0, next.tick - 1) : null;

  for (let tick = chunk.firstTick; tick < chunk.lastTick; tick += 1) {
    while (changeIndex < chunk.changes.length) {
      const change = chunk.changes[changeIndex];
      if (!change || change.tick !== tick) break;
      held = { steer: change.steer, brake: change.brake };
      changeIndex += 1;
    }
    if (isPaused(tick, pauses)) {
      next = {
        ...next,
        tick: tick + 1,
        vehicle: { ...next.vehicle },
        traffic: next.traffic.map((actor) => ({ ...actor })),
        hazards: next.hazards.map((hazard) => ({ ...hazard })),
      };
      continue;
    }
    const beforeCrash = next.vehicle.crashed;
    next = step(next, held, world);
    if (!beforeCrash && next.vehicle.crashed) crashTick = tick;
  }

  return {
    state: next,
    result: {
      ok: true,
      verifiedTick: chunk.lastTick,
      highWaterMm: creditedDistanceMm(next),
      crashed: next.vehicle.crashed,
      crashTick,
    },
  };
}

function validChange(change: InputChange, chunk: ReplayChunk): boolean {
  return (
    isInt(change.tick) &&
    change.tick >= chunk.firstTick &&
    change.tick < chunk.lastTick &&
    inputInRange(change)
  );
}

function isPaused(tick: number, pauses: Array<{ startTick: number; endTick: number }>): boolean {
  return pauses.some((pause) => tick >= pause.startTick && tick <= pause.endTick);
}

function cloneState(state: SimState): SimState {
  return {
    tick: state.tick,
    seed: state.seed,
    simVersion: state.simVersion,
    pathBuild: state.pathBuild,
    vehicle: { ...state.vehicle },
    traffic: state.traffic.map((actor) => ({ ...actor })),
    hazards: state.hazards.map((hazard) => ({ ...hazard })),
    biome: state.biome,
    surface: state.surface,
    restartGrade: state.restartGrade,
  };
}
