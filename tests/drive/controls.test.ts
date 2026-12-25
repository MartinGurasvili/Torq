import { describe, expect, it } from "vitest";
import { emptyControls, quantizeInput } from "@/game/input/controls";

describe("drive control mapping", () => {
  it("maps Left to screen-left negative steer and Right to screen-right positive steer", () => {
    expect(quantizeInput({ ...emptyControls(), left: true })).toEqual({ steer: -100, brake: 0 });
    expect(quantizeInput({ ...emptyControls(), right: true })).toEqual({ steer: 100, brake: 0 });
    expect(quantizeInput({ ...emptyControls(), left: true, right: true })).toEqual({ steer: 0, brake: 0 });
    expect(quantizeInput({ ...emptyControls(), brake: true })).toEqual({ steer: 0, brake: 100 });
  });
});
