import { describe, expect, it } from "vitest";
import { CHUNK_LENGTH_MM, SIM_VERSION, createWorld } from "@/game/sim";

describe("seed windows", () => {
  it("generates 10000 seeded windows with continuous joins", () => {
    const biomes = new Set<string>();
    for (let seed = 0; seed < 10_000; seed += 1) {
      const world = createWorld(seed, SIM_VERSION);
      const windowS = (seed % 80) * CHUNK_LENGTH_MM;
      world.sampleRoad(windowS + 256_000);
      const join = windowS + CHUNK_LENGTH_MM;
      const left = world.chunksAround(join - 1, 0, 0)[0];
      const right = world.chunksAround(join, 0, 0)[0];
      const end = left?.samples[left.samples.length - 1];
      const start = right?.samples[0];
      expect(end?.xMm).toBe(start?.xMm);
      expect(end?.zMm).toBe(start?.zMm);
      expect(end?.tangentMilliDeg).toBe(start?.tangentMilliDeg);
      expect(end?.heightMm).toBe(start?.heightMm);
      expect(end?.surface).toBe(start?.surface);
      expect(end?.bankMilliDeg).toBe(start?.bankMilliDeg);
      const sample = world.sampleRoad(windowS + 64_000);
      biomes.add(sample.biome);
      expect(Number.isInteger(sample.xMm)).toBe(true);
      expect(Number.isInteger(sample.halfWidthMm)).toBe(true);
    }
    expect(biomes.has("highlands")).toBe(true);
    expect(biomes.has("pine") || biomes.has("rocky") || biomes.has("alpine")).toBe(true);
  }, 120_000);

  it("covers long-run seams and late biomes", () => {
    const world = createWorld(4242, SIM_VERSION);
    for (const s of [0, 1_000_000, 2_000_000, 5_000_000, 8_000_000, 12_000_000]) {
      const sample = world.sampleRoad(s);
      expect(sample.sMm).toBe(s);
      expect(sample.biome).toBeTruthy();
    }
    expect(world.sampleRoad(8_000_000).biome).toBe("alpine");
  });
});
