import { CHECKPOINT_MM } from "@/game/definitions";
import { MathUtils } from "three";

export function winterAt(sMm: number) {
  const km = Math.max(0, sMm / 1_000_000);
  return {
    snow: 0.24 + 0.76 * Math.sqrt(Math.min(1, km / 10)),
    sunset: MathUtils.smoothstep(km, 0.4, 2.6),
    night: MathUtils.smoothstep(km, 2.4, 5.4),
  };
}

export const SNOWLINE_M = CHECKPOINT_MM[1] / 1000;

// Metres relative to handover, not the preview station. Increase packed snow
// coverage through the pines, then leave a colder, denser crust at altitude.
export function powderAt(metres: number, across: number) {
  const onset = MathUtils.smoothstep(metres, SNOWLINE_M, SNOWLINE_M + 14);
  const depth = MathUtils.smoothstep(metres, SNOWLINE_M, 8000);
  const edge = Math.abs(across - 0.5);
  const wander = 0.012 * Math.sin(metres * 0.23) + 0.005 * Math.sin(metres * 1.1);
  const track = Math.abs(Math.abs(edge + wander - 0.25) - 0.11);
  const powder = MathUtils.smoothstep(track, 0.015, 0.083);
  const texture = Math.sin(metres * 2 + across * 37) * 0.035 + Math.sin(metres * 5) * 0.01;
  return onset * Math.min(1, 0.36 + 0.2 * depth + 0.38 * powder + texture + 0.1 * MathUtils.smoothstep(edge, 0.38, 0.49));
}

export function speedLens(speedMmPerTick: number, reduced: boolean) {
  if (reduced) return { fovBoost: 0, blur: 0 };
  const t = Math.min(1, Math.max(0, (speedMmPerTick - 180) / 300));
  const blur = Math.min(1, Math.max(0, (speedMmPerTick - 300) / 180));
  return { fovBoost: 8 * t * t * (3 - 2 * t), blur };
}

export function fallAngle(progress: number) {
  const t = Math.min(1, Math.max(0, progress));
  if (t < 0.8) return (Math.PI / 2) * (t / 0.8) ** 2;
  return Math.PI / 2 - 0.07 * Math.sin(Math.PI * (t - 0.8) / 0.2);
}