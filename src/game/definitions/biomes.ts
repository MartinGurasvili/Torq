import type { BiomeId, SurfaceId } from "./constants";

export type BiomeDef = {
  id: BiomeId;
  startSMm: number;
  halfWidthMm: number;
  corridorExtraMm: number;
  surfaces: readonly SurfaceId[];
  curveMilliDegPerM: number;
};

export const BIOMES: Record<BiomeId, BiomeDef> = {
  highlands: {
    id: "highlands",
    startSMm: 0,
    halfWidthMm: 3_800,
    corridorExtraMm: 3_400,
    surfaces: ["tarmac", "tarmac", "tarmac", "gravel"],
    curveMilliDegPerM: 90,
  },
  pine: {
    id: "pine",
    startSMm: 2_000_000,
    halfWidthMm: 3_600,
    corridorExtraMm: 3_200,
    surfaces: ["tarmac", "gravel", "gravel", "mud"],
    curveMilliDegPerM: 140,
  },
  rocky: {
    id: "rocky",
    startSMm: 5_000_000,
    halfWidthMm: 3_400,
    corridorExtraMm: 3_000,
    surfaces: ["gravel", "gravel", "mud", "tarmac"],
    curveMilliDegPerM: 190,
  },
  alpine: {
    id: "alpine",
    startSMm: 8_000_000,
    halfWidthMm: 3_300,
    corridorExtraMm: 3_200,
    surfaces: ["ice", "gravel", "ice", "tarmac"],
    curveMilliDegPerM: 220,
  },
};

export const BIOME_ORDER: readonly BiomeId[] = ["highlands", "pine", "rocky", "alpine"];
