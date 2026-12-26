import type { BiomeId, WorldView } from "@/contracts/sim";
import { roadPoint } from "./roadFrame";

export function villageAt(sMm: number, biome: BiomeId) {
  const local = sMm % 620_000;
  return biome === "highlands" && ((local >= 68_000 && local <= 128_000) || (local >= 396_000 && local < 435_000));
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
