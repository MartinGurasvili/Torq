/**
 * Consumer contract for the drive-verification sim.
 * Implementation lives in `@/game/sim` and `@/game/definitions`.
 */

export const TICK_HZ = 60;
export const CHUNK_LENGTH_MM = 128_000;

export type SurfaceId = "tarmac" | "gravel" | "mud" | "ice";
export type BiomeId = "highlands" | "pine" | "rocky" | "alpine";
export type HazardKind = "oncoming" | "truck" | "tree" | "rockfall" | "avalanche";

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

export type SimModule = {
  SIM_VERSION: string;
  TICK_HZ: 60;
  CHUNK_LENGTH_MM: 128_000;
  createWorld(seed: number, simVersion: string): WorldView;
  createInitialState(args: { seed: number; simVersion: string; startMm?: number; restartGrade?: number | null }): SimState;
  speedGrade(state: SimState): number;
  step(state: SimState, input: SimInput, world: WorldView): SimState;
  interpolate(prev: SimState, next: SimState, alpha: number): VisualPose;
  creditedDistanceMm(state: SimState): number;
  replayChunk(
    state: SimState,
    world: WorldView,
    chunk: ReplayChunk,
  ): { state: SimState; result: ReplayResult };
  INTRO_HANDOVER_TICK: number;
  introDriveInput(state: SimState, world: WorldView): SimInput;
  sampleCliffRoad(world: WorldView, sMm: number): RoadSample;
};
