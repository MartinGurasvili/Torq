import { INTRO_HANDOVER_TICK } from "@/game/definitions";

export const ORBIT_MS = 1800;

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
