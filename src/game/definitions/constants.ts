export const SIM_VERSION = "torq-sim-3";
export const PATH_BUILD = "capo-verde-2";
// The curated drive shares a single centreline and scenery across preview and replay.
export const CAPE_SEED = 710042;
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