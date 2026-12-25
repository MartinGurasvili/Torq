import {
  SIM_VERSION,
  createInitialState,
  createWorld,
  interpolate,
  step,
  type InputChange,
  type SimInput,
  type SimState,
} from "../../src/game/sim/index";
import { hashState } from "../../src/game/sim/hash";

export type RenderHz = 30 | 60 | 120;

export type ScheduleResult = {
  seed: number;
  lastTick: number;
  renderHz: RenderHz;
  tick: number;
  highWaterMm: number;
  crashed: boolean;
  crashReason: string | null;
  hash: string;
  frames: number;
  interpolatedFrames: number;
  simSteps: number;
};

const NEUTRAL: SimInput = { steer: 0, brake: 0 };

export function runRenderSchedule(args: {
  seed: number;
  lastTick: number;
  renderHz: RenderHz;
  changes?: InputChange[];
}): ScheduleResult {
  const world = createWorld(args.seed, SIM_VERSION);
  let prev: SimState = createInitialState({ seed: args.seed, simVersion: SIM_VERSION });
  let next = prev;
  const changes = [...(args.changes ?? [])].sort((a, b) => a.tick - b.tick);
  let changeIndex = 0;
  let held: SimInput = NEUTRAL;
  const frameUnits = 120 / args.renderHz;
  let acc = 0;
  let frames = 0;
  let interpolatedFrames = 0;
  let simSteps = 0;

  while (next.tick < args.lastTick) {
    acc += frameUnits;
    let stepped = false;
    while (acc >= 2 && next.tick < args.lastTick) {
      while (changeIndex < changes.length) {
        const change = changes[changeIndex];
        if (!change || change.tick !== next.tick) break;
        held = { steer: change.steer, brake: change.brake };
        changeIndex += 1;
      }
      prev = next;
      next = step(next, held, world);
      acc -= 2;
      simSteps += 1;
      stepped = true;
    }
    interpolate(prev, next, acc / 2);
    frames += 1;
    if (!stepped) interpolatedFrames += 1;
  }

  return {
    seed: args.seed,
    lastTick: args.lastTick,
    renderHz: args.renderHz,
    tick: next.tick,
    highWaterMm: next.vehicle.highWaterMm,
    crashed: next.vehicle.crashed,
    crashReason: next.vehicle.crashReason,
    hash: hashState(next),
    frames,
    interpolatedFrames,
    simSteps,
  };
}
