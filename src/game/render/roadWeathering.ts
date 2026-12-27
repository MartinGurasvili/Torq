import { tunnelsBetween } from "@/game/sim/tunnels";

function noise(cell: number, channel: number) {
  let x = Math.imul(cell, 0x9e3779b1) ^ Math.imul(channel, 0x85ebca77);
  x = Math.imul(x ^ (x >>> 16), 0x7feb352d);
  return ((x ^ (x >>> 15)) >>> 0) / 0x1_0000_0000;
}

function envelope(t: number, power: number) {
  // World-station subtraction can put a strip endpoint a few ulps past 1.
  return t > 0 && t < 1 ? Math.sin(Math.PI * t) ** power : 0;
}

export type RoadMark = {
  start: number;
  length: number;
  edges: (t: number) => [number, number];
};

export const POOL_CELL_M = 19;
export function puddleIn(cell: number, seed?: number): RoadMark | null {
  if (noise(cell, 1) < 0.26) return null;
  const start = cell * POOL_CELL_M + 0.7 + 7 * noise(cell, 2);
  const length = 2.2 + 8.5 * noise(cell, 3) ** 1.6;
  // Exclude the whole pool if even one end lies under a portal. This also
  // removes its reflection plane and wheel splash trigger.
  if (seed !== undefined && tunnelsBetween(seed, start * 1000, (start + length) * 1000).length) return null;
  const center = 0.18 + 0.64 * noise(cell, 4);
  const width = 0.027 + 0.105 * noise(cell, 5);
  const twist = (noise(cell, 6) - 0.5) * 0.24;
  const phase = noise(cell, 7) * Math.PI * 2;
  return {
    start, length,
    edges(t) {
      const path = center + twist * (t - 0.5) + 0.026 * Math.sin(t * 5 + phase);
      const half = width * envelope(t, 0.55 + noise(cell, 8) * 0.9);
      return [
        Math.max(0.035, path - half * (0.9 + 0.37 * Math.sin(t * 15 + phase))),
        Math.min(0.965, path + half * (0.95 + 0.29 * Math.sin(t * 22 - phase))),
      ];
    },
  };
}

export function puddleDepth(mark: RoadMark, stationM: number, across: number) {
  const phase = (stationM - mark.start) / mark.length;
  if (phase <= 0 || phase >= 1) return 0;
  const [left, right] = mark.edges(phase);
  return Math.min(1, Math.max(0, Math.min(across - left, right - across) * 70));
}

export const CRACK_CELL_M = 13;
export function cracksIn(cell: number): RoadMark[] {
  if (noise(cell, 11) < 0.24) return [];
  const start = cell * CRACK_CELL_M + 0.45 + 5.2 * noise(cell, 12);
  const length = 0.4 + 6.1 * noise(cell, 13) ** 1.5;
  const center = 0.22 + 0.56 * noise(cell, 14);
  const drift = (noise(cell, 15) - 0.5) * 0.52;
  const phase = noise(cell, 16) * Math.PI * 2;
  const width = 0.0013 + 0.0025 * noise(cell, 17);
  const path = (t: number) => center + drift * (t - 0.5) +
    0.014 * Math.sin(phase + t * 11) + 0.007 * Math.sin(t * 29 - phase);
  const ribbon = (start: number, length: number, path: (t: number) => number, width: number): RoadMark => ({
    start, length,
    edges(t) {
      const x = path(t);
      const half = width * envelope(t, 0.55) * (0.66 + 0.34 * Math.cos(phase + t * 14) ** 2);
      const bounded = Math.min(0.96, Math.max(0.04, x));
      return [bounded - half, bounded + half];
    },
  });
  const marks = [ribbon(start, length, path, width)];
  if (length > 1.4 && noise(cell, 18) > 0.37) {
    const join = 0.25 + 0.34 * noise(cell, 19);
    const fork = (noise(cell, 20) < 0.5 ? -1 : 1) * (0.04 + 0.12 * noise(cell, 21));
    marks.push(ribbon(start + length * join, length * 0.32,
      (t) => path(join + t * 0.32) + fork * t + 0.009 * Math.sin(t * 14), width * 0.68));
  }
  return marks;
}
