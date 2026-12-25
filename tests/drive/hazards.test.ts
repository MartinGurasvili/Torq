import { describe, expect, it } from "vitest";
import { SIM_VERSION, createWorld } from "@/game/sim";
import { worldInternals } from "@/game/sim/world";
import { proveEscape } from "@/game/sim/generate";
import { BIOMES } from "@/game/definitions";

describe("hazards", () => {
  it("places warned hazards with a proved escape corridor", () => {
    let avalanches = 0;
    let placed = 0;
    for (let seed = 1; seed <= 40; seed += 1) {
      const view = createWorld(seed, SIM_VERSION);
      const world = worldInternals(view);
      world.ensureThroughS(2_400_000);
      placed += world.hazards.length;
      for (const hazard of world.hazards) {
        expect(hazard.warnFromTick).toBeLessThan(hazard.activeFromTick);
        expect(hazard.activeFromTick - hazard.warnFromTick).toBeGreaterThanOrEqual(180);
        const sample = view.sampleRoad(hazard.sMm);
        const corridor = sample.halfWidthMm + BIOMES[sample.biome].corridorExtraMm;
        expect(
          proveEscape({
            surface: sample.surface,
            halfWidthMm: sample.halfWidthMm,
            corridorHalfMm: corridor,
            hazardLatMm: hazard.lateralMm,
            hazardWidthMm: hazard.widthMm,
            escapeLateralMm: hazard.escapeLateralMm,
            warningTicks: hazard.activeFromTick - hazard.warnFromTick,
            blockingLatMm: null,
          }),
        ).toBe(true);
        if (hazard.kind === "avalanche") avalanches += 1;
      }
    }
    expect(placed).toBeGreaterThan(0);
    expect(avalanches).toBeGreaterThan(0);
  });
});
