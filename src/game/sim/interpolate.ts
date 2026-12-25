import type { SimState, VisualPose } from "./types";

function lerp(a: number, b: number, alpha: number): number {
  return a + (b - a) * alpha;
}

function clampAlpha(alpha: number): number {
  if (alpha < 0) return 0;
  if (alpha > 1) return 1;
  return alpha;
}

export function interpolate(prev: SimState, next: SimState, alpha: number): VisualPose {
  const t = clampAlpha(alpha);
  const speed = lerp(prev.vehicle.speedMmPerTick, next.vehicle.speedMmPerTick, t);
  const sMm = lerp(prev.vehicle.sMm, next.vehicle.sMm, t);
  const wheelSpinMilliRad = ((sMm * 6_283) / 2_390) | 0;
  const heading = lerp(prev.vehicle.headingMilliDeg, next.vehicle.headingMilliDeg, t);
  const latVel = next.vehicle.lateralMm - prev.vehicle.lateralMm;
  return {
    sMm,
    lateralMm: lerp(prev.vehicle.lateralMm, next.vehicle.lateralMm, t),
    headingMilliDeg: heading,
    speedMmPerTick: speed,
    wheelSpinMilliRad,
    bodyRollMilliDeg: clampVisual(latVel * 18 + ((heading / 20) | 0), -12_000, 12_000),
    suspensionMm: next.surface === "tarmac" ? 40 : next.surface === "gravel" ? 70 : 90,
  };
}

function clampVisual(n: number, min: number, max: number): number {
  if (n < min) return min;
  if (n > max) return max;
  return n;
}
