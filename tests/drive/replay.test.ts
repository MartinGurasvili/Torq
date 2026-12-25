import { describe, expect, it } from "vitest";
import { SIM_VERSION, createInitialState, createWorld, replayChunk } from "@/game/sim";

describe("replayChunk", () => {
  it("holds the last input between changes", () => {
    const world = createWorld(21, SIM_VERSION);
    const start = createInitialState({ seed: 21, simVersion: SIM_VERSION });
    const held = replayChunk(start, world, {
      firstTick: 0,
      lastTick: 31,
      changes: [{ tick: 0, steer: 40, brake: 0 }],
      pauses: [],
    });
    const explicit = replayChunk(start, world, {
      firstTick: 0,
      lastTick: 31,
      changes: [
        { tick: 0, steer: 40, brake: 0 },
        { tick: 10, steer: 40, brake: 0 },
      ],
      pauses: [],
    });
    expect(held.result.ok).toBe(true);
    expect(held.state.vehicle.lateralMm).toBe(explicit.state.vehicle.lateralMm);
  });

  it("does not advance physics or distance during pauses", () => {
    const world = createWorld(21, SIM_VERSION);
    const start = createInitialState({ seed: 21, simVersion: SIM_VERSION });
    const paused = replayChunk(start, world, {
      firstTick: 0,
      lastTick: 21,
      changes: [{ tick: 0, steer: 0, brake: 0 }],
      pauses: [{ startTick: 5, endTick: 10 }],
    });
    const compact = replayChunk(start, world, {
      firstTick: 0,
      lastTick: 15,
      changes: [{ tick: 0, steer: 0, brake: 0 }],
      pauses: [],
    });
    expect(paused.result.ok).toBe(true);
    expect(paused.state.vehicle.highWaterMm).toBe(compact.state.vehicle.highWaterMm);
    expect(paused.state.vehicle.sMm).toBe(compact.state.vehicle.sMm);
  });

  it("rejects gaps, overlaps, bad inputs and unknown versions", () => {
    const world = createWorld(4, SIM_VERSION);
    const start = createInitialState({ seed: 4, simVersion: SIM_VERSION });
    expect(
      replayChunk(start, world, { firstTick: 2, lastTick: 5, changes: [], pauses: [] }).result.error,
    ).toBe("tick gap");
    const advanced = replayChunk(start, world, {
      firstTick: 0,
      lastTick: 4,
      changes: [],
      pauses: [],
    }).state;
    expect(
      replayChunk(advanced, world, { firstTick: 2, lastTick: 6, changes: [], pauses: [] }).result
        .error,
    ).toBe("overlapping chunk");
    expect(
      replayChunk(start, world, {
        firstTick: 0,
        lastTick: 2,
        changes: [{ tick: 0, steer: 140, brake: 0 }],
        pauses: [],
      }).result.ok,
    ).toBe(false);
    expect(() => createWorld(4, "other")).toThrow(/unknown simVersion/);
  });

  it("accepts the GameHost half-open chunk shape", () => {
    const world = createWorld(9, SIM_VERSION);
    const start = createInitialState({ seed: 9, simVersion: SIM_VERSION });
    const first = replayChunk(start, world, {
      firstTick: 0,
      lastTick: 60,
      changes: [{ tick: 0, steer: 0, brake: 0 }],
      pauses: [],
    });
    expect(first.result.ok).toBe(true);
    expect(first.result.verifiedTick).toBe(60);
    expect(first.state.tick).toBe(60);
    const second = replayChunk(first.state, world, {
      firstTick: 60,
      lastTick: 120,
      changes: [{ tick: 60, steer: 0, brake: 0 }],
      pauses: [],
    });
    expect(second.result.ok).toBe(true);
    expect(second.state.tick).toBe(120);
  });

  it("replays from a JSON checkpoint the server can persist", () => {
    const world = createWorld(9, SIM_VERSION);
    const start = createInitialState({ seed: 9, simVersion: SIM_VERSION });
    const first = replayChunk(start, world, {
      firstTick: 0,
      lastTick: 30,
      changes: [{ tick: 0, steer: 10, brake: 0 }],
      pauses: [],
    });
    const restored = JSON.parse(JSON.stringify(first.state)) as typeof first.state;
    const continued = replayChunk(restored, world, {
      firstTick: 30,
      lastTick: 60,
      changes: [{ tick: 30, steer: 10, brake: 0 }],
      pauses: [],
    });
    const direct = replayChunk(start, world, {
      firstTick: 0,
      lastTick: 60,
      changes: [{ tick: 0, steer: 10, brake: 0 }],
      pauses: [],
    });
    expect(continued.result.ok).toBe(true);
    expect(continued.state.vehicle.highWaterMm).toBe(direct.state.vehicle.highWaterMm);
    expect(continued.state.vehicle.sMm).toBe(direct.state.vehicle.sMm);
  });
});
