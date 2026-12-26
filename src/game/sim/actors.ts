import { CAPE_SEED, LOOKAHEAD_MM, ONCOMING_SPEED_MM_PER_TICK, LOOKBEHIND_MM, SPEED_CEILING_MM_PER_TICK, SURFACES } from "@/game/definitions";
import { PASS_TRAFFIC_LEAD_MM, trafficAtTick, type HazardSpec, type TrafficSpec } from "./generate";
import { absInt } from "./math";
import type { HazardActor, SimState, TrafficActor } from "./types";
import type { DriveWorld } from "./world";

export function trafficActorsAt(world: DriveWorld, tick: number, sMm: number, previous?: SimState): TrafficActor[] {
  if (world.seed === CAPE_SEED) {
    // Advance only actors already in the replay state. Newly streamed sections
    // contribute at a single crossing, not at an absolute time since tick zero.
    const active: TrafficActor[] = [];
    if (!previous) return active;
    for (const car of previous.traffic) {
      const next = car.sMm + ONCOMING_SPEED_MM_PER_TICK;
      if (next >= sMm - LOOKBEHIND_MM) active.push({...car, sMm:next});
    }
    for (const spec of world.traffic) {
      const trigger = spec.spawnSMm - PASS_TRAFFIC_LEAD_MM;
      if (previous.vehicle.sMm >= trigger || sMm < trigger) continue;
      const {id, kind, spawnSMm, lateralMm, lengthMm, widthMm} = spec;
      active.push({id, kind, sMm:spawnSMm, lateralMm, lengthMm, widthMm});
    }
    return active;
  }
  const out: TrafficActor[] = [];
  for (const spec of world.traffic) {
    const pose = trafficAtTick(spec, tick);
    if (pose.sMm < sMm - LOOKBEHIND_MM || pose.sMm > sMm + LOOKAHEAD_MM) continue;
    if (pose.sMm < -20_000) continue;
    out.push({
      id: spec.id,
      kind: spec.kind,
      sMm: pose.sMm,
      lateralMm: pose.lateralMm,
      lengthMm: spec.lengthMm,
      widthMm: spec.widthMm,
    });
  }
  return out;
}

export function hazardActorsAt(world: DriveWorld, _tick: number, sMm: number): HazardActor[] {
  const out: HazardActor[] = [];
  for (const spec of world.hazards) {
    if (spec.sMm < sMm - LOOKBEHIND_MM || spec.sMm > sMm + LOOKAHEAD_MM) continue;
    const warningTicks = Math.max(180, spec.activeFromTick - spec.warnFromTick);
    const approach = world.seed === CAPE_SEED ? SPEED_CEILING_MM_PER_TICK : SURFACES.tarmac.topSpeedMmPerTick;
    const warnDist = approach * warningTicks;
    const halfLen = (spec.lengthMm / 2) | 0;
    const warning = sMm >= spec.sMm - warnDist && sMm <= spec.sMm + halfLen;
    const active =
      spec.kind === "tree"
        ? absInt(sMm - spec.sMm) <= halfLen + 2_300
        : absInt(sMm - spec.sMm) <= halfLen;
    if (!warning && !active) continue;
    out.push(toHazardActor(spec, warning, active));
  }
  return out;
}

export function trafficHazardActors(traffic: TrafficActor[], seed: number, playerSMm: number): HazardActor[] {
  return traffic.map((actor) => {
    const warning = actor.sMm > playerSMm - 8_000 && actor.sMm < playerSMm + (seed === CAPE_SEED ? 150_000 : 90_000);
    return {
      id: actor.id,
      kind: actor.kind,
      sMm: actor.sMm,
      lateralMm: actor.lateralMm,
      lengthMm: actor.lengthMm,
      widthMm: actor.widthMm,
      warning,
      active: true,
      escapeLateralMm: actor.kind === "oncoming" ? -actor.lateralMm : -actor.lateralMm,
    };
  });
}

function toHazardActor(spec: HazardSpec, warning: boolean, active: boolean): HazardActor {
  return {
    id: spec.id,
    kind: spec.kind,
    sMm: spec.sMm,
    lateralMm: spec.lateralMm,
    lengthMm: spec.lengthMm,
    widthMm: spec.widthMm,
    warning,
    active,
    escapeLateralMm: spec.escapeLateralMm,
  };
}

export function envelopesOverlap(
  aS: number,
  aLat: number,
  aLen: number,
  aWid: number,
  bS: number,
  bLat: number,
  bLen: number,
  bWid: number,
): boolean {
  const aHalfL = (aLen / 2) | 0;
  const aHalfW = (aWid / 2) | 0;
  const bHalfL = (bLen / 2) | 0;
  const bHalfW = (bWid / 2) | 0;
  return (
    aS + aHalfL >= bS - bHalfL &&
    aS - aHalfL <= bS + bHalfL &&
    aLat + aHalfW >= bLat - bHalfW &&
    aLat - aHalfW <= bLat + bHalfW
  );
}

export function trafficSpecById(world: DriveWorld, id: number): TrafficSpec | undefined {
  return world.traffic.find((spec) => spec.id === id);
}