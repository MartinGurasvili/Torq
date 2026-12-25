import type { RewardPercent } from "@/contracts/checkout";

export const CAMPAIGN_ID = "campaign_alpine_2026";
export const CAMPAIGN_VERSION = "campaign-1";
export const REWARD_TTL_HOURS = 48;

export const THRESHOLDS: ReadonlyArray<{ mm: number; percent: RewardPercent }> = [
  { mm: 500_000, percent: 5 },
  { mm: 1_500_000, percent: 10 },
  { mm: 3_000_000, percent: 15 },
  { mm: 5_000_000, percent: 20 },
  { mm: 10_000_000, percent: 25 },
];

export function percentForDistanceMm(distanceMm: number): RewardPercent | 0 {
  let best: RewardPercent | 0 = 0;
  for (const row of THRESHOLDS) {
    if (distanceMm >= row.mm) {
      best = row.percent;
    }
  }
  return best;
}

export function nextThresholdMm(distanceMm: number): number | null {
  for (const row of THRESHOLDS) {
    if (distanceMm < row.mm) {
      return row.mm;
    }
  }
  return null;
}

export const ROUTE_BOOK_STAGES = [
  {
    id: "stage_highlands",
    title: "Highlands road",
    prompt:
      "The pass opens on dry tarmac. A slower farm truck sits ahead. The left shoulder is packed gravel.",
    warning: "The truck is braking for a cattle grid.",
    choices: [
      { id: "hold_lane", label: "Hold the lane and wait behind the truck", safe: true },
      { id: "gravel_pass", label: "Ease onto the gravel shoulder and pass", safe: true },
      { id: "force_gap", label: "Force a gap on the inside of the bend", safe: false },
    ],
  },
  {
    id: "stage_pine",
    title: "Pine forest",
    prompt:
      "The road narrows between pines. An oncoming car appears beyond the next crest.",
    warning: "Sight line is short. The verge is mud.",
    choices: [
      { id: "slow_yield", label: "Slow and keep to the tarmac until the car passes", safe: true },
      { id: "mud_verge", label: "Drop onto the mud verge to give room", safe: true },
      { id: "hold_speed", label: "Keep speed and hope the crest is clear", safe: false },
    ],
  },
  {
    id: "stage_rocky",
    title: "Rocky pass",
    prompt:
      "Loose stone covers the outer lane. A forecast rockfall sign stands before a cut cliff.",
    warning: "Dust is already moving on the cliff face.",
    choices: [
      { id: "wait_fall", label: "Stop short of the cut and wait for the fall to finish", safe: true },
      { id: "inner_line", label: "Take the inner line at walking pace", safe: true },
      { id: "run_cut", label: "Drive the cut before the stones land", safe: false },
    ],
  },
  {
    id: "stage_avalanche",
    title: "Alpine snow",
    prompt:
      "Snow covers the upper pass. A plume is moving on the slope above a signed escape bay.",
    warning: "The avalanche warning is visible. The bay is reachable.",
    choices: [
      { id: "escape_bay", label: "Steer into the signed escape bay and wait", safe: true },
      { id: "reverse_clear", label: "Stop and reverse to the last clear marker", safe: true },
      { id: "outrun", label: "Accelerate to outrun the plume", safe: false },
    ],
  },
  {
    id: "stage_summit",
    title: "Summit descent",
    prompt:
      "Ice films the shaded hairpins. The valley road is visible below.",
    warning: "Braking distance is longer on ice.",
    choices: [
      { id: "gentle_descent", label: "Descend gently and use the full hairpin", safe: true },
      { id: "early_brake", label: "Brake early on the approach to each bend", safe: true },
      { id: "late_brake", label: "Carry speed and brake at the apex", safe: false },
    ],
  },
] as const;

export function routeBookDistanceMm(completedSafeStages: number): number {
  if (completedSafeStages <= 0) {
    return 0;
  }
  const index = Math.min(completedSafeStages, THRESHOLDS.length) - 1;
  return THRESHOLDS[index]?.mm ?? 0;
}
