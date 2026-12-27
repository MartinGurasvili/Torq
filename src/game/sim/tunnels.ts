import { isPassSeed } from "@/game/definitions";
import { Rng, streamSeed } from "./prng";

export type Tunnel = { startMm: number; endMm: number; midMm: number };

// Beyond both the shared preview and the restart run-up, so neither can begin
// underground and changing variation never alters road that is already on screen.
const FIRST_TUNNEL_MM = 1_250_000;
export const TUNNEL_SHOULDER_MM = 700;
export const TUNNEL_TAPER_MM = 26_000;

const TUNNELS = new Map<number, Tunnel[]>();

function tunnelsThrough(seed: number, sMm: number): Tunnel[] {
  let list = TUNNELS.get(seed);
  if (!list) TUNNELS.set(seed, list = []);
  let last = list[list.length - 1];
  while (!last || last.startMm - TUNNEL_TAPER_MM <= sMm) {
    const rng = new Rng(streamSeed(seed, "terrain", 500_000 + list.length));
    const startMm = last
      ? last.endMm + 1_400_000 + rng.nextInt(1_700) * 1_000
      : FIRST_TUNNEL_MM + rng.nextInt(240) * 1_000;
    const lengthMm = 170_000 + rng.nextInt(110) * 1_000;
    last = { startMm, endMm: startMm + lengthMm, midMm: startMm + ((lengthMm / 2_000) | 0) * 1_000 };
    list.push(last);
  }
  return list;
}

export function tunnelsBetween(seed: number, fromMm: number, toMm: number): Tunnel[] {
  if (!isPassSeed(seed)) return [];
  return tunnelsThrough(seed, toMm).filter((tunnel) => tunnel.endMm >= fromMm && tunnel.startMm <= toMm);
}

/** The mountain changes sides underground, where neither the cliff nor the drop is visible. */
export function cliffFlipped(seed: number, sMm: number): boolean {
  if (!isPassSeed(seed)) return false;
  let flipped = false;
  for (const tunnel of tunnelsThrough(seed, sMm)) {
    if (tunnel.midMm > sMm) break;
    flipped = !flipped;
  }
  return flipped;
}

/** Wall-side run-off. It narrows to the tunnel kerb so a portal never appears across an open shoulder. */
export function tunnelProfile(seed: number, sMm: number, openMm: number): { tunnel: boolean; shoulderMm: number } {
  const near = tunnelsBetween(seed, sMm - TUNNEL_TAPER_MM, sMm + TUNNEL_TAPER_MM)[0];
  if (!near) return { tunnel: false, shoulderMm: openMm };
  if (sMm >= near.startMm && sMm <= near.endMm) return { tunnel: true, shoulderMm: TUNNEL_SHOULDER_MM };
  const away = sMm < near.startMm ? near.startMm - sMm : sMm - near.endMm;
  return {
    tunnel: false,
    shoulderMm: TUNNEL_SHOULDER_MM + (((openMm - TUNNEL_SHOULDER_MM) * away) / TUNNEL_TAPER_MM | 0),
  };
}
