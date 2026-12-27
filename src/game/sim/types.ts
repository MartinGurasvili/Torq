import type { BiomeId, HazardKind, SurfaceId } from "@/game/definitions";

export type { BiomeId, HazardKind, SurfaceId };

export type SimInput = {
  steer: number;
  brake: number;
};

export type VehicleState = {
  sMm: number;
  lateralMm: number;
  speedMmPerTick: number;
  headingMilliDeg: number;
  /** Sideways travel per tick. On snow it lags behind the steering. */
  slideMmPerTick: number;
  crashed: boolean;
  crashReason: string | null;
  highWaterMm: number;
};

export type TrafficActor = {
  id: number;
  kind: "oncoming" | "truck";
  sMm: number;
  lateralMm: number;
  lengthMm: number;
  widthMm: number;
};

export type HazardActor = {
  id: number;
  kind: HazardKind;
  sMm: number;
  lateralMm: number;
  lengthMm: number;
  widthMm: number;
  warning: boolean;
  active: boolean;
  escapeLateralMm: number;
};

export type SimState = {
  tick: number;
  seed: number;
  simVersion: string;
  pathBuild: string;
  vehicle: VehicleState;
  traffic: TrafficActor[];
  hazards: HazardActor[];
  biome: BiomeId;
  surface: SurfaceId;
  /** Speed grade a restarted run resumed at, or null for a run from the start. */
  restartGrade: number | null;
};

export type CliffSide = -1 | 1;

export type RoadSample = {
  sMm: number;
  xMm: number;
  yMm: number;
  zMm: number;
  tangentMilliDeg: number;
  heightMm: number;
  bankMilliDeg: number;
  halfWidthMm: number;
  surface: SurfaceId;
  biome: BiomeId;
  curvatureMilliDegPerM: number;
  wallSide: CliffSide;
  seaSide: CliffSide;
  /** Wall-side run-off beyond the carriageway. */
  shoulderMm: number;
  tunnel: boolean;
};

export type ChunkProp = {
  kind: "pine" | "rock" | "post";
  sMm: number;
  lateralMm: number;
  scaleMilli: number;
};

export type ChunkSnapshot = {
  index: number;
  startSMm: number;
  lengthMm: number;
  samples: RoadSample[];
  props: ChunkProp[];
};

export type WorldView = {
  seed: number;
  simVersion: string;
  sampleRoad(sMm: number): RoadSample;
  chunksAround(sMm: number, behindMm: number, aheadMm: number): ChunkSnapshot[];
};

export type VisualPose = {
  sMm: number;
  lateralMm: number;
  headingMilliDeg: number;
  speedMmPerTick: number;
  wheelSpinMilliRad: number;
  bodyRollMilliDeg: number;
  suspensionMm: number;
};

export type InputChange = { tick: number; steer: number; brake: number };

export type ReplayChunk = {
  firstTick: number;
  lastTick: number;
  changes: InputChange[];
  pauses: Array<{ startTick: number; endTick: number }>;
};

export type ReplayResult = {
  ok: boolean;
  verifiedTick: number;
  highWaterMm: number;
  crashed: boolean;
  crashTick: number | null;
  error?: string;
};
