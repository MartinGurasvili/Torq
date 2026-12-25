import { describe, expect, it } from "vitest";
import { INTRO_HANDOVER_TICK } from "@/game/definitions";
import { introCountdown } from "@/game/host/introCountdown";

describe("intro countdown", () => {
  it("shows 3, 2, 1 across the 180 intro ticks and clears at handover", () => {
    expect(INTRO_HANDOVER_TICK).toBe(180);
    expect(introCountdown(0)).toBe("3");
    expect(introCountdown(59)).toBe("3");
    expect(introCountdown(60)).toBe("2");
    expect(introCountdown(119)).toBe("2");
    expect(introCountdown(120)).toBe("1");
    expect(introCountdown(179)).toBe("1");
    expect(introCountdown(180)).toBeNull();
  });
});
