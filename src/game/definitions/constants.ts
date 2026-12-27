export const SIM_VERSION = "torq-sim-3";
export const PATH_BUILD = "alpine-pass-5";
// The curated drive shares a single centreline and scenery across preview and replay.
export const CAPE_SEED = 710042;
// The low 20 bits identify that survey. The bits above them vary its tunnels,
// hazards and scenery, so every run differs but remains replayable from its seed.
const PASS_SPAN = 0x100000;
export const PASS_VARIATIONS = 4_096;
export function isPassSeed(seed: number): boolean {
  return (seed >>> 0) % PASS_SPAN === CAPE_SEED;
}
export function passSeed(variation: number): number {
  return CAPE_SEED + (variation % PASS_VARIATIONS) * PASS_SPAN;
}
export const ROLL_IN_LIMIT_MM = 420_000;
export const TICK_HZ = 60 as const;
export const CHUNK_LENGTH_MM = 128_000 as const;
export const SAMPLE_STEP_MM = 1_000;
export const SAMPLES_PER_CHUNK = CHUNK_LENGTH_MM / SAMPLE_STEP_MM;

export const STEER_MIN = -100;
export const STEER_MAX = 100;
export const BRAKE_MIN = 0;
export const BRAKE_MAX = 100;

export const CHECKPOINT_MM = [500_000, 1_500_000, 3_000_000, 5_000_000, 10_000_000] as const;

// A restart rolls in here and holds the first checkpoint's credit until control
// is handed over. The run-up is clear of obstacles, traffic triggers and tunnels.
export const RESTART_STATION_MM = 980_000;
// Packed snow, and the grip lost to it, begins at the second checkpoint.
export const SNOWLINE_MM = CHECKPOINT_MM[1];

export const WARNING_FLOOR_TICKS = 180;
export const REACTION_TICKS = 24;
export const LOOKAHEAD_MM = 220_000;
export const LOOKBEHIND_MM = 48_000;
export const RENDER_REBASE_MM = 1_000_000;
export const OPENING_CLEAR_MM = 600_000;
export const OPENING_TRAFFIC_MM = 1_200_000;
export const INTRO_HANDOVER_TICK = 180;
export const PATH_SEGMENT_MM = 64_000;
export const PATH_EASE_MM = 8_000;

export const SPEED_CEILING_MM_PER_TICK = 602;
export const SURFACE_IDS = ["tarmac", "gravel", "mud", "ice"] as const;
export const BIOME_IDS = ["highlands", "pine", "rocky", "alpine"] as const;
export const HAZARD_KINDS = ["oncoming", "truck", "tree", "rockfall", "avalanche"] as const;

export type SurfaceId = (typeof SURFACE_IDS)[number];
export type BiomeId = (typeof BIOME_IDS)[number];
export type HazardKind = (typeof HAZARD_KINDS)[number];