import type { HazardKind } from "./constants";

export type HazardDef = {
  kind: HazardKind;
  lengthMm: number;
  widthMm: number;
  warningTicks: number;
  activeTicks: number;
};

export const HAZARDS: Record<HazardKind, HazardDef> = {
  oncoming: {
    kind: "oncoming",
    lengthMm: 4_400,
    widthMm: 1_800,
    warningTicks: 180,
    activeTicks: 0,
  },
  truck: {
    kind: "truck",
    lengthMm: 8_200,
    widthMm: 2_400,
    warningTicks: 180,
    activeTicks: 0,
  },
  tree: {
    kind: "tree",
    lengthMm: 2_800,
    widthMm: 5_400,
    warningTicks: 200,
    activeTicks: 10_000_000,
  },
  rockfall: {
    kind: "rockfall",
    lengthMm: 3_600,
    widthMm: 2_800,
    warningTicks: 220,
    activeTicks: 240,
  },
  avalanche: {
    kind: "avalanche",
    lengthMm: 18_000,
    widthMm: 6_400,
    warningTicks: 360,
    activeTicks: 300,
  },
};

export const ONCOMING_SPEED_MM_PER_TICK = -190;
export const TRUCK_SPEED_MM_PER_TICK = 150;
