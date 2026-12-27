import type { SimState } from "./types";

export function hashState(state: SimState): string {
  const canonical = JSON.stringify({
    tick: state.tick,
    seed: state.seed,
    simVersion: state.simVersion,
    pathBuild: state.pathBuild,
    vehicle: state.vehicle,
    traffic: state.traffic,
    hazards: state.hazards,
    biome: state.biome,
    surface: state.surface,
    restartGrade: state.restartGrade,
  });
  let h = 2166136261;
  for (let i = 0; i < canonical.length; i += 1) {
    h ^= canonical.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}
