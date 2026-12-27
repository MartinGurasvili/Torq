import type { WorldView } from "@/contracts/sim";
import { isPassSeed } from "@/game/definitions";
import { tunnelsBetween } from "@/game/sim/tunnels";
import { roadPoint } from "./roadFrame";
import { routeNoise, SHARED_ROUTE_MM, variationAt } from "./routeVariation";

const HAMLET_MM = 230_000;
const HAZARD_CHUNK_MM = 128_000;

// Surveyed villages first, then hamlets drawn for this run. A settlement always
// follows a tunnel, on whichever side the cliff now stands.
export function villageAt(world: WorldView, sMm: number) {
  if (!isPassSeed(world.seed) || sMm < SHARED_ROUTE_MM) {
    const local = sMm % 620_000;
    return world.sampleRoad(sMm).biome === "highlands" &&
      ((local >= 68_000 && local <= 128_000) || (local >= 396_000 && local < 435_000));
  }
  // Leave the middle of each road section to its fallen trees and rockfall.
  if (Math.abs(sMm % HAZARD_CHUNK_MM - HAZARD_CHUNK_MM / 2) < 17_000) return false;
  const tunnel = tunnelsBetween(world.seed, sMm - 128_000, sMm + 24_000)[0];
  if (tunnel) return sMm > tunnel.endMm + 16_000;
  const variation = variationAt(world.seed, sMm);
  const hamlet = Math.floor(sMm / HAMLET_MM);
  if (routeNoise(variation, hamlet, 1) < 0.38) return false;
  const from = hamlet * HAMLET_MM + routeNoise(variation, hamlet, 2) * 90_000;
  return sMm >= from && sMm < from + 40_000 + routeNoise(variation, hamlet, 3) * 100_000;
}

// Heading-up map of the next 180 metres, projected from the same centreline
// as the tyres. Fit tight hairpins without changing which direction is up.
export function routeTrace(world: WorldView, sMm: number) {
  const here = roadPoint(world, sMm, 0);
  const cos = Math.cos(here.heading), sin = Math.sin(here.heading);
  const points = [];
  let scale = 0.45;
  for (let i = 1; i <= 30; i++) {
    const at = roadPoint(world, sMm + i * 6000, 0);
    const dx = at.x - here.x, dz = at.z - here.z;
    const x = dz * sin - dx * cos, y = dz * cos + dx * sin;
    scale = Math.min(scale, 53 / Math.max(1, Math.abs(x)), 18 / Math.max(1, -y));
    points.push({x, y});
  }
  return "M60 90" + points.map(({x,y}) => ` L${(60 + x * scale).toFixed(1)} ${(90 - y * scale).toFixed(1)}`).join("");
}
