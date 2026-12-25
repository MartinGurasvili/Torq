import { describe, expect, it } from "vitest";
import { createWorld } from "@/game/sim";
import { roadPoint } from "@/game/render/roadFrame";

describe("road frame heading", () => {
  it("keeps the rendered tangent continuous across the 0/360 wrap", () => {
    const world = createWorld(424242, "torq-sim-3");
    const before = roadPoint(world, 400, 0).heading;
    const mid = roadPoint(world, 500, 0).heading;
    const after = roadPoint(world, 600, 0).heading;
    const step = Math.abs(mid - before) + Math.abs(after - mid);
    expect(step).toBeLessThan(0.05);
  });
});
