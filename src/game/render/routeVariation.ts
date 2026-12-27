import { isPassSeed } from "@/game/definitions";

// The preview, the restart run-up and the live run share this stretch, so it
// must look the same in every variation. Everything past it is drawn per run.
export const SHARED_ROUTE_MM = 700_000;

export function variationAt(seed: number, sMm: number) {
  return isPassSeed(seed) && sMm >= SHARED_ROUTE_MM ? (seed >>> 20) + 1 : 0;
}

export function routeNoise(variation: number, index: number, salt = 0) {
  let n = Math.imul(index | 0, 0x9e3779b1) ^ Math.imul(variation + 1, 0x85ebca77) ^ Math.imul(salt + 1, 0xc2b2ae3d);
  n = Math.imul(n ^ (n >>> 15), 0x2c1b3c6d);
  n = Math.imul(n ^ (n >>> 12), 0x297a2d39);
  return ((n ^ (n >>> 15)) >>> 0) / 4_294_967_296;
}

/** Smooth 0-1 value along the route, for groves, clearings and changes in tree height. */
export function routeDrift(variation: number, sMm: number, lengthMm: number, salt = 0) {
  const at = sMm / lengthMm, cell = Math.floor(at), t = at - cell;
  const a = routeNoise(variation, cell, salt), b = routeNoise(variation, cell + 1, salt);
  return a + (b - a) * t * t * (3 - 2 * t);
}
