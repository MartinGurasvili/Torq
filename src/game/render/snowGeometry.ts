import * as THREE from "three";
import type { WorldView } from "@/contracts/sim";
import { winterAt } from "./alpine";
import { roadPoint } from "./roadFrame";
import { routeDrift, variationAt } from "./routeVariation";

// Continuous ploughed banks, sampled at absolute stations so they keep
// their shape when the streamed window moves.
export function snowBanks(world: WorldView, centreM: number, phone: boolean) {
  const positions: number[] = [], uv: number[] = [], indices: number[] = [];
  const spacing = phone ? 1.5 : 0.75;
  const bands = phone ? 6 : 9;
  for (const side of [-1, 1]) {
    let previous = -1;
    for (let m = centreM - 336; m <= centreM + 384; m += spacing) {
      const s = m * 1000;
      const frame = roadPoint(world, s, 0);
      if (frame.tunnel) {
        previous = -1;
        continue;
      }
      const wall = side === frame.wallSide;
      const seed = variationAt(world.seed, s);
      const drift = (length: number, salt: number) => routeDrift(seed, s, length * 1000, salt + side);
      const cover = THREE.MathUtils.smoothstep(drift(13, 71) + 0.3 * drift(4, 74), 0.18, 0.79);
      const depth = winterAt(s).snow * (0.3 + 0.8 * cover);
      const width = (wall ? 1.12 : 0.42) * (0.62 + drift(6, 80) + depth * 0.55);
      const height = (wall ? 0.72 : 0.34) * depth * (0.56 + drift(3, 84) * 0.72 + drift(1.5, 93) * 0.24);
      const edge = wall ? frame.corridorM : frame.halfWidthM + 0.28;
      const crest = 0.52 + 0.22 * drift(5, 90);
      const first = positions.length / 3;
      for (let col = 0; col <= bands; col++) {
        const t = col / bands;
        const offset = side * (edge + (t - 0.76) * width);
        const slope = (t - crest) / (t < crest ? crest : 1 - crest);
        const y = height * (1 - slope * slope) - 0.055 - 0.38 * t ** 12;
        positions.push(frame.x - Math.cos(frame.heading) * offset, frame.y + y, frame.z + Math.sin(frame.heading) * offset);
        uv.push(m / 3, t * 0.56);
        if (previous < 0 || !col) continue;
        const a = previous + col - 1, b = first + col - 1;
        if (side > 0) indices.push(a, a+1, b, b, a+1, b+1);
        else indices.push(a, b, a+1, b, b+1, a+1);
      }
      previous = first;
    }
  }
  const mesh = new THREE.BufferGeometry();
  mesh.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  mesh.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  mesh.setIndex(indices);
  mesh.computeVertexNormals();
  return mesh;
}

// Round the eaves in metres before varying the snow depth per chalet.
export function roofSnow() {
  const mesh = new THREE.BoxGeometry(6.8, 0.5, 5.4, 18, 4, 14);
  const pos = mesh.getAttribute("position");
  const p = new THREE.Vector3(), core = new THREE.Vector3();
  const half = new THREE.Vector3(3.19, 0.04, 2.49);
  const min = half.clone().negate();
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i);
    core.copy(p).clamp(min, half);
    p.sub(core).setLength(0.21).add(core);
    const wind = Math.sin(p.x * 2.1 + p.z) * 0.048 + Math.cos(3.8 * p.z - p.x) * 0.032;
    const lip = Math.max(Math.abs(p.x) / 3.4, Math.abs(p.z) / 2.7) ** 6;
    p.y += wind + 0.09 * (1 - lip) - lip * (0.06 + 0.035 * Math.sin(p.x * 6 + p.z * 4));
    pos.setXYZ(i, p.x + wind * lip, p.y, p.z + wind * lip);
  }
  mesh.computeVertexNormals();
  return mesh;
}
