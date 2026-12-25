import type { SurfaceId } from "./constants";

export type SurfaceDef = {
  id: SurfaceId;
  topSpeedMmPerTick: number;
  accelMmPerTick: number;
  brakeMmPerTick: number;
  dragMmPerTick: number;
  steerGain: number;
  latRecovery: number;
  grip: number;
  headingRampMilliDeg: number;
  headingCentre: number;
  shoulderTopSpeedMmPerTick: number;
  shoulderDragMmPerTick: number;
};

export const SURFACES: Record<SurfaceId, SurfaceDef> = {
  tarmac: {
    id: "tarmac",
    topSpeedMmPerTick: 417,
    accelMmPerTick: 4,
    brakeMmPerTick: 12,
    dragMmPerTick: 1,
    steerGain: 18,
    latRecovery: 28,
    grip: 256,
    headingRampMilliDeg: 240,
    headingCentre: 12,
    shoulderTopSpeedMmPerTick: 250,
    shoulderDragMmPerTick: 3,
  },
  gravel: {
    id: "gravel",
    topSpeedMmPerTick: 340,
    accelMmPerTick: 3,
    brakeMmPerTick: 9,
    dragMmPerTick: 2,
    steerGain: 14,
    latRecovery: 18,
    grip: 196,
    headingRampMilliDeg: 200,
    headingCentre: 10,
    shoulderTopSpeedMmPerTick: 210,
    shoulderDragMmPerTick: 4,
  },
  mud: {
    id: "mud",
    topSpeedMmPerTick: 240,
    accelMmPerTick: 3,
    brakeMmPerTick: 7,
    dragMmPerTick: 3,
    steerGain: 11,
    latRecovery: 14,
    grip: 160,
    headingRampMilliDeg: 170,
    headingCentre: 8,
    shoulderTopSpeedMmPerTick: 160,
    shoulderDragMmPerTick: 5,
  },
  ice: {
    id: "ice",
    topSpeedMmPerTick: 300,
    accelMmPerTick: 3,
    brakeMmPerTick: 5,
    dragMmPerTick: 1,
    steerGain: 9,
    latRecovery: 8,
    grip: 112,
    headingRampMilliDeg: 140,
    headingCentre: 6,
    shoulderTopSpeedMmPerTick: 190,
    shoulderDragMmPerTick: 2,
  },
};

export const CONSERVATIVE_LAT_MM_PER_TICK = 36;
export const CONSERVATIVE_ICE_LAT_MM_PER_TICK = 24;
