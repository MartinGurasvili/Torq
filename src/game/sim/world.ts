import { CAPE_SEED, CHUNK_LENGTH_MM, LOOKAHEAD_MM, SIM_VERSION } from "@/game/definitions";
import {
  generateChunk,
  generateHazardsForChunk,
  generateTrafficForChunk,
  interpolateSample,
  startPose,
  type GeneratedChunk,
  type HazardSpec,
  type Pose,
  type TrafficSpec,
} from "./generate";
import type { ChunkSnapshot, RoadSample, WorldView } from "./types";

export class DriveWorld {
  readonly seed: number;
  readonly simVersion: string;
  readonly chunks: GeneratedChunk[] = [];
  readonly traffic: TrafficSpec[] = [];
  readonly hazards: HazardSpec[] = [];
  private endPose: Pose;

  constructor(seed: number, simVersion: string) {
    this.seed = seed >>> 0;
    this.simVersion = simVersion;
    this.endPose = startPose(this.seed);
  }

  ensureThroughS(sMm: number): void {
    const need = Math.max(0, sMm) + LOOKAHEAD_MM;
    const lastIndex = (need / CHUNK_LENGTH_MM) | 0;
    while (this.chunks.length <= lastIndex) {
      this.appendChunk();
    }
  }

  sampleRoad(sMm: number): RoadSample {
    const s = sMm < 0 ? 0 : sMm;
    this.ensureThroughS(s);
    const index = Math.min((s / CHUNK_LENGTH_MM) | 0, this.chunks.length - 1);
    const chunk = this.chunks[index];
    if (!chunk) {
      this.ensureThroughS(s + CHUNK_LENGTH_MM);
      return this.sampleRoad(s);
    }
    const local = s - chunk.startSMm;
    const last = chunk.samples.length - 1;
    if (local >= last * 1_000) {
      const end = chunk.samples[last];
      if (end) return end;
    }
    const i = Math.min((local / 1_000) | 0, last - 1);
    const a = chunk.samples[i];
    const b = chunk.samples[i + 1];
    if (!a) {
      const fallback = chunk.samples[0];
      if (!fallback) throw new Error("chunk has no samples");
      return fallback;
    }
    if (!b || local % 1_000 === 0) return a;
    return interpolateSample(a, b, s);
  }

  chunksAround(sMm: number, behindMm: number, aheadMm: number): ChunkSnapshot[] {
    const from = Math.max(0, sMm - Math.max(0, behindMm));
    const to = Math.max(0, sMm + Math.max(0, aheadMm));
    this.ensureThroughS(to);
    const first = (from / CHUNK_LENGTH_MM) | 0;
    const last = (to / CHUNK_LENGTH_MM) | 0;
    const out: ChunkSnapshot[] = [];
    for (let i = first; i <= last; i += 1) {
      const chunk = this.chunks[i];
      if (!chunk) continue;
      out.push({
        index: chunk.index,
        startSMm: chunk.startSMm,
        lengthMm: CHUNK_LENGTH_MM,
        samples: chunk.samples.map((sample) => ({ ...sample })),
        props: chunk.props.map((prop) => ({ ...prop })),
      });
    }
    return out;
  }

  private appendChunk(): void {
    const index = this.chunks.length;
    const generated = generateChunk(this.seed, index, this.endPose);
    this.chunks.push(generated.chunk);
    this.endPose = generated.end;
    const traffic = generateTrafficForChunk(this.seed, generated.chunk);
    const hazards = generateHazardsForChunk(this.seed, generated.chunk, traffic);
    for (const hazard of hazards) {
      const conflict = this.hazards.some(
        (prev) =>
          Math.abs(prev.sMm - hazard.sMm) < 48_000 &&
          (prev.kind === "avalanche" || hazard.kind === "avalanche"),
      );
      if (!conflict) this.hazards.push(hazard);
    }
    // Pass encounters are triggered by station. A newly prefetched chunk must
    // never retroactively remove a vehicle from the current run or its replay.
    if (this.seed === CAPE_SEED) {
      this.traffic.push(...traffic);
      return;
    }
    const avalanches = this.hazards.filter((hazard) => hazard.kind === "avalanche");
    const crossesAvalanche = (spec: TrafficSpec) =>
      avalanches.some((hazard) => {
        if (Math.abs(spec.spawnSMm - hazard.sMm) <= 220_000) return true;
        const half = (((spec.lengthMm + hazard.lengthMm) / 2) | 0) + 40_000;
        const earliest = (hazard.sMm / 417) | 0;
        const latest = (hazard.sMm / 160) | 0;
        for (let tick = earliest; tick <= latest; tick += 30) {
          const sMm = spec.spawnSMm + spec.speedMmPerTick * tick;
          if (Math.abs(sMm - hazard.sMm) <= half) return true;
        }
        return false;
      });
    this.traffic.push(...traffic.filter((spec) => !crossesAvalanche(spec)));
    for (let i = this.traffic.length - 1; i >= 0; i -= 1) {
      const spec = this.traffic[i];
      if (spec && crossesAvalanche(spec)) this.traffic.splice(i, 1);
    }
  }
}

const INTERNALS = new WeakMap<WorldView, DriveWorld>();

export function assertSimVersion(simVersion: string): void {
  if (simVersion !== SIM_VERSION) {
    throw new Error(`unknown simVersion: ${simVersion}`);
  }
}

export function createWorld(seed: number, simVersion: string): WorldView {
  assertSimVersion(simVersion);
  const internal = new DriveWorld(seed, simVersion);
  internal.ensureThroughS(0);
  const view: WorldView = {
    seed: internal.seed,
    simVersion: internal.simVersion,
    sampleRoad: (sMm: number) => internal.sampleRoad(sMm),
    chunksAround: (sMm: number, behindMm: number, aheadMm: number) =>
      internal.chunksAround(sMm, behindMm, aheadMm),
  };
  INTERNALS.set(view, internal);
  return view;
}

export function worldInternals(world: WorldView): DriveWorld {
  const found = INTERNALS.get(world);
  if (found) return found;
  const created = createWorld(world.seed, world.simVersion);
  const internal = INTERNALS.get(created);
  if (!internal) {
    throw new Error("world internals missing");
  }
  return internal;
}
