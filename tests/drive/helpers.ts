import {
  SIM_VERSION,
  createInitialState,
  createWorld,
  replayChunk,
  step,
  type ReplayChunk,
  type SimInput,
  type SimState,
  type WorldView,
} from "@/game/sim";
import { hashState } from "@/game/sim/hash";

export function boot(seed: number): { world: WorldView; state: SimState } {
  return {
    world: createWorld(seed, SIM_VERSION),
    state: createInitialState({ seed, simVersion: SIM_VERSION }),
  };
}

export function driveTicks(
  seed: number,
  ticks: number,
  input: SimInput = { steer: 0, brake: 0 },
): SimState {
  const { world, state } = boot(seed);
  let next = state;
  for (let i = 0; i < ticks; i += 1) {
    next = step(next, input, world);
  }
  return next;
}

export function replayAll(
  seed: number,
  lastTick: number,
  changes: ReplayChunk["changes"] = [],
  pauses: ReplayChunk["pauses"] = [],
): { state: SimState; hash: string } {
  const { world, state } = boot(seed);
  const replayed = replayChunk(state, world, {
    firstTick: 0,
    lastTick,
    changes,
    pauses,
  });
  if (!replayed.result.ok) {
    throw new Error(replayed.result.error ?? "replay failed");
  }
  return { state: replayed.state, hash: hashState(replayed.state) };
}
