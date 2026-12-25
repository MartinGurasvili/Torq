import { describe, expect, it } from "vitest";
import { escapeSideLabel } from "@/game/host/hazardWarning";

describe("hazard warning side", () => {
  it("names the open side using the road-right lateral sign", () => {
    expect(escapeSideLabel(1_500)).toBe("right");
    expect(escapeSideLabel(-1_500)).toBe("left");
  });
});
