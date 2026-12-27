import { describe, expect, it } from "vitest";
import { HAZARDS } from "@/game/definitions";
import { hazardDrawSize, meshFitsEnvelope } from "@/game/render/hazardPose";

describe("hazard drawing envelopes", () => {
  it.each(["tree", "rockfall", "avalanche", "oncoming", "truck"] as const)(
    "keeps the drawn %s inside the published length and width",
    (kind) => {
      const spec = HAZARDS[kind];
      const drawn = hazardDrawSize(kind, spec.lengthMm, spec.widthMm);
      expect(meshFitsEnvelope(drawn, spec.lengthMm, spec.widthMm)).toBe(true);
      expect(drawn.lengthM).toBeGreaterThan(spec.lengthMm / 1000 * 0.9);
      expect(drawn.widthM).toBeGreaterThan(spec.widthMm / 1000 * 0.9);
      if (kind === "tree") {
        expect(drawn.heightM).toBeLessThanOrEqual(spec.lengthMm / 1000);
        expect(drawn.heightM).toBeGreaterThan(spec.lengthMm / 1000 * 0.8);
      }
    },
  );

});
