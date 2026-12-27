import { INTRO_HANDOVER_TICK } from "@/game/definitions";

export const ORBIT_MS = 1800;
export const PREVIEW_START_MM = 325_000;
const PREVIEW_END_MM = 1_115_000;

export function previewStation(distanceMm: number) {
  return PREVIEW_START_MM + distanceMm % (PREVIEW_END_MM - PREVIEW_START_MM);
}

// Small corrections through the bends. The driver straightens up and
// returns to the centreline as the camera moves behind the car.
export function previewPose(station: number, blend: number) {
  const phase = (station - PREVIEW_START_MM) / 38_000;
  const lateralMm = (620 * Math.sin(phase) + 220 * Math.sin(phase * 1.9)) * blend;
  const slope = (620 * Math.cos(phase) + 418 * Math.cos(phase * 1.9)) / 38_000;
  return { lateralMm, headingMilliDeg: Math.atan(slope) * 180_000 / Math.PI * blend };
}

export function orbitBlend(elapsedMs: number) {
  const t = Math.max(0, Math.min(1, elapsedMs / ORBIT_MS));
  return 1 - t * t * (3 - 2 * t);
}

export function introCountdown(tick: number, handoverTick = INTRO_HANDOVER_TICK): "3" | "2" | "1" | null {
  if (tick >= handoverTick) {
    return null;
  }
  const slice = Math.max(1, Math.floor(handoverTick / 3));
  if (tick < slice) return "3";
  if (tick < slice * 2) return "2";
  return "1";
}
