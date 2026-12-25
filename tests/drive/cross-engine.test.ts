import { describe, expect, it } from "vitest";
import { replayAll } from "./helpers";

describe("cross-engine replay", () => {
  it("matches identical Node replays and records the host engine", () => {
    const a = replayAll(31415, 300, [{ tick: 0, steer: 8, brake: 0 }]);
    const b = replayAll(31415, 300, [{ tick: 0, steer: 8, brake: 0 }]);
    expect(a.hash).toBe(b.hash);
    expect(a.state.vehicle.highWaterMm).toBe(b.state.vehicle.highWaterMm);
    expect(process.release.name).toBe("node");
  });

  it("keeps a second isolated replay on the same integer path", () => {
    const first = replayAll(2718, 180, [{ tick: 0, steer: -16, brake: 4 }]);
    const second = replayAll(2718, 180, [{ tick: 0, steer: -16, brake: 4 }]);
    expect(second.hash).toBe(first.hash);
    expect(second.state.tick).toBe(180);
  });
});
