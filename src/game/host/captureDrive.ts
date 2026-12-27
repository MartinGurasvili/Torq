import type { SimInput, SimState, WorldView } from "@/contracts/sim";
import { imminentHazard } from "./hazardWarning";
import { EXPEDITION_4X4, ONCOMING_SPEED_MM_PER_TICK, TRUCK_SPEED_MM_PER_TICK, isPassSeed } from "@/game/definitions";
import { followCliffRoadInput } from "@/game/sim/intro";

const CAR_HALF_MM = EXPEDITION_4X4.halfWidthMm;
const CLEAR_PAD_MM = 220;
const SCAN_PAD_MM = 40;
const SEA_KEEP_MM = 220;
const WALL_KEEP_MM = 140;
const ESCAPE_PAD_MM = 280;

function halfWidthMm(hazard: SimState["hazards"][number]): number {
  return (hazard.widthMm / 2) | 0;
}

function isTraffic(hazard: SimState["hazards"][number]): boolean {
  return hazard.kind === "truck" || hazard.kind === "oncoming";
}

function passedHazard(state: SimState, hazard: SimState["hazards"][number]): boolean {
  return (
    state.vehicle.sMm >
    hazard.sMm + ((hazard.lengthMm / 2) | 0) + EXPEDITION_4X4.halfLengthMm + 400
  );
}

function relevantHazard(state: SimState, hazard: SimState["hazards"][number]): boolean {
  if (passedHazard(state, hazard)) return false;
  const ahead = hazard.sMm - state.vehicle.sMm;
  if (isTraffic(hazard)) {
    return ahead > -((hazard.lengthMm / 2) | 0) - EXPEDITION_4X4.halfLengthMm - 800 && ahead < 80_000;
  }
  return Boolean(hazard.warning || hazard.active);
}

function clearsHazard(
  hazard: SimState["hazards"][number],
  lateralMm: number,
  padMm = CLEAR_PAD_MM,
): boolean {
  const carMin = lateralMm - CAR_HALF_MM;
  const carMax = lateralMm + CAR_HALF_MM;
  const hazardMin = hazard.lateralMm - halfWidthMm(hazard);
  const hazardMax = hazard.lateralMm + halfWidthMm(hazard);
  return carMax < hazardMin - padMm || carMin > hazardMax + padMm;
}

function clearsAll(hazards: SimState["hazards"], lateralMm: number, padMm = CLEAR_PAD_MM): boolean {
  return hazards.every((hazard) => clearsHazard(hazard, lateralMm, padMm));
}

function clampTarget(sample: ReturnType<WorldView["sampleRoad"]>, lateralMm: number): number {
  const seaMax = sample.halfWidthMm - CAR_HALF_MM - SEA_KEEP_MM;
  const wallMax =
    sample.halfWidthMm + sample.shoulderMm - CAR_HALF_MM - WALL_KEEP_MM;
  let next = lateralMm;
  const seaCap = sample.halfWidthMm - CAR_HALF_MM - 700;
  if (next * sample.seaSide > seaCap) next = sample.seaSide * seaCap;
  if (next * sample.seaSide > seaMax) next = sample.seaSide * seaMax;
  if (next * sample.wallSide > wallMax) next = sample.wallSide * wallMax;
  return next;
}

function paddedEscape(
  sample: ReturnType<WorldView["sampleRoad"]>,
  hazard: SimState["hazards"][number],
): number {
  const escape = hazard.escapeLateralMm;
  if (Math.abs(escape) > sample.halfWidthMm - 200) {
    return clampTarget(sample, escape);
  }
  const away = escape >= hazard.lateralMm ? 1 : -1;
  const padded = escape + away * ESCAPE_PAD_MM;
  if (Math.abs(padded) > sample.halfWidthMm - CAR_HALF_MM - 80) {
    return clampTarget(sample, escape);
  }
  return clampTarget(sample, padded);
}

function chooseTarget(state: SimState, world: WorldView): number {
  const sample = world.sampleRoad(state.vehicle.sMm);
  const threats = state.hazards.filter((hazard) => relevantHazard(state, hazard));
  const current = state.vehicle.lateralMm;
  if (threats.length === 0) return 0;
  if (clearsAll(threats, current, SCAN_PAD_MM) && clearsAll(threats, 0, SCAN_PAD_MM)) return 0;
  if (clearsAll(threats, current, SCAN_PAD_MM)) return clampTarget(sample, current);
  const ordered = [...threats].sort(
    (a, b) => Math.abs(a.sMm - state.vehicle.sMm) - Math.abs(b.sMm - state.vehicle.sMm),
  );
  const nearest = ordered[0];
  const avalancheOpen = threats.some(
    (hazard) => hazard.kind === "avalanche" && !clearsHazard(hazard, current, SCAN_PAD_MM),
  );
  const closeTruck = threats.find(
    (hazard) =>
      isTraffic(hazard) &&
      Math.abs(hazard.sMm - state.vehicle.sMm) < 10_000 &&
      !clearsHazard(hazard, current, SCAN_PAD_MM),
  );
  if (avalancheOpen && !closeTruck && current * sample.wallSide > -200) {
    const scannedAvalanche = scanClearingLateral(sample, threats, current);
    if (scannedAvalanche !== null && !crossesCloseTruck(state, threats, current, scannedAvalanche)) {
      return scannedAvalanche;
    }
    const avalanche = threats.find((hazard) => hazard.kind === "avalanche");
    if (avalanche) {
      const escape = paddedEscape(sample, avalanche);
      if (!crossesCloseTruck(state, threats, current, escape)) return escape;
    }
  }
  if (nearest && !clearsHazard(nearest, current, SCAN_PAD_MM)) {
    const escape = paddedEscape(sample, nearest);
    if (
      clearsHazard(nearest, escape, SCAN_PAD_MM) &&
      !crossesCloseTruck(state, threats, current, escape)
    ) {
      return escape;
    }
  }
  if (
    nearest &&
    !isTraffic(nearest) &&
    !passedHazard(state, nearest) &&
    clearsHazard(nearest, current, 0)
  ) {
    return paddedEscape(sample, nearest);
  }
  for (const hazard of ordered) {
    const escape = paddedEscape(sample, hazard);
    if (clearsAll(threats, escape) && !crossesCloseTruck(state, threats, current, escape)) {
      return escape;
    }
  }

  const scanned = scanClearingLateral(sample, threats, current);
  const wallCommit =
    scanned !== null &&
    scanned * sample.wallSide > 1_200 &&
    current * sample.seaSide < 900 &&
    state.vehicle.headingMilliDeg * sample.wallSide > 800;
  if (scanned !== null && !crossesCloseTruck(state, threats, current, scanned)) {
    return scanned;
  }
  if (wallCommit && scanned !== null && current * sample.wallSide > 0) {
    return scanned;
  }
  return clampTarget(sample, current);
}

function trafficSpeedMmPerTick(hazard: SimState["hazards"][number]): number {
  return hazard.kind === "oncoming" ? ONCOMING_SPEED_MM_PER_TICK : TRUCK_SPEED_MM_PER_TICK;
}

function crossesCloseTruck(
  state: SimState,
  threats: SimState["hazards"],
  current: number,
  target: number,
): boolean {
  const playerSpeed = Math.max(90, Math.min(state.vehicle.speedMmPerTick, 210));
  const latSpeed = 14;
  const crossTicks = Math.max(48, ((Math.abs(target - current) + latSpeed - 1) / latSpeed) | 0);
  return threats.some((hazard) => {
    if (!isTraffic(hazard)) return false;
    const truckMin = hazard.lateralMm - halfWidthMm(hazard) - CAR_HALF_MM;
    const truckMax = hazard.lateralMm + halfWidthMm(hazard) + CAR_HALF_MM;
    const lo = Math.min(current, target);
    const hi = Math.max(current, target);
    if (!(lo < truckMax && hi > truckMin)) return false;
    const trafficSpeed = trafficSpeedMmPerTick(hazard);
    const halfLen = ((hazard.lengthMm / 2) | 0) + EXPEDITION_4X4.halfLengthMm + 2_400;
    if (hazard.sMm + ((hazard.lengthMm / 2) | 0) < state.vehicle.sMm - EXPEDITION_4X4.halfLengthMm) {
      return false;
    }
    for (let tick = 0; tick <= crossTicks; tick += 3) {
      const playerS = state.vehicle.sMm + playerSpeed * tick;
      const trafficS = hazard.sMm + trafficSpeed * tick;
      if (Math.abs(trafficS - playerS) > halfLen) continue;
      const playerLat = current + (((target - current) * tick) / crossTicks) | 0;
      if (playerLat > truckMin && playerLat < truckMax) return true;
    }
    return false;
  });
}

function scanClearingLateral(
  sample: ReturnType<WorldView["sampleRoad"]>,
  threats: SimState["hazards"],
  current: number,
): number | null {
  const wallMax =
    sample.halfWidthMm + sample.shoulderMm - CAR_HALF_MM - WALL_KEEP_MM;
  let best: number | null = null;
  let bestScore = Number.POSITIVE_INFINITY;
  for (let lat = -wallMax; lat <= wallMax; lat += 20) {
    const candidate = clampTarget(sample, lat);
    if (!clearsAll(threats, candidate, CLEAR_PAD_MM)) continue;
    const seaShoulder = candidate * sample.seaSide > sample.halfWidthMm - CAR_HALF_MM;
    const score =
      Math.abs(candidate - current) +
      (seaShoulder ? 8_000 : 0) +
      (Math.abs(candidate) > sample.halfWidthMm ? 400 : 0);
    if (score < bestScore) {
      bestScore = score;
      best = candidate;
    }
  }
  if (best !== null && best * sample.wallSide > sample.halfWidthMm - 400) {
    const pushed = clampTarget(sample, best + sample.wallSide * ESCAPE_PAD_MM);
    if (clearsAll(threats, pushed, CLEAR_PAD_MM)) return pushed;
  }
  return best;
}

export function captureDriveInput(state: SimState, world?: WorldView): SimInput {
  if (!world || state.vehicle.crashed) {
    return { steer: 0, brake: 0 };
  }
  const sample = world.sampleRoad(state.vehicle.sMm);
  if (isPassSeed(state.seed)) {
    // Use the same warning order as the HUD. Follow the open lane rather
    // than trying to clear two consecutive, opposite obstacles at once.
    const hazard = imminentHazard(state);
    let goal = hazard?.kind === "oncoming" ? -1000 : hazard?.escapeLateralMm ?? 0;
    // A warning can arrive underground. Wait for the portal before taking a shoulder.
    if (sample.tunnel) goal = Math.max(-1_600, Math.min(1_600, goal));
    const delta = goal - state.vehicle.lateralMm;
    const steer = Math.max(-100, Math.min(100, Math.round(delta / 19 - state.vehicle.headingMilliDeg / 145)));
    return { steer, brake: Math.abs(delta) > 2500 && state.vehicle.speedMmPerTick > 330 ? 60 : 0 };
  }
  let target = chooseTarget(state, world);
  const nearby = state.hazards.filter((hazard) => relevantHazard(state, hazard));
  const blockedTruck = nearby.find(
    (hazard) =>
      isTraffic(hazard) &&
      hazard.sMm - state.vehicle.sMm < 28_000 &&
      !clearsHazard(hazard, state.vehicle.lateralMm, SCAN_PAD_MM),
  );
  if (blockedTruck) {
    const escape = clampTarget(sample, blockedTruck.escapeLateralMm);
    if (clearsAll(nearby, escape, SCAN_PAD_MM)) target = escape;
  }
  const seaEdge = state.vehicle.lateralMm * sample.seaSide;
  const wallEdge = state.vehicle.lateralMm * sample.wallSide;
  if (seaEdge > sample.halfWidthMm - 2_000) {
    target = sample.wallSide * 800;
  } else if (
    wallEdge > sample.halfWidthMm + sample.shoulderMm - CAR_HALF_MM - 420
  ) {
    target = sample.wallSide * (sample.halfWidthMm + 700);
  }
  const threats = state.hazards.filter((hazard) => relevantHazard(state, hazard));
  const stillNeedSea =
    target * sample.seaSide > 200 && !clearsAll(threats, state.vehicle.lateralMm, SCAN_PAD_MM);
  const crossingToWall =
    target * sample.wallSide > 1_200 &&
    !clearsAll(threats, state.vehicle.lateralMm, SCAN_PAD_MM);
  const wallRecover =
    state.vehicle.lateralMm * sample.wallSide > sample.halfWidthMm - 400 &&
    state.vehicle.headingMilliDeg * sample.wallSide > 800;
  const staticThreats = threats.filter((hazard) => !isTraffic(hazard));
  const trafficClear = clearsAll(
    threats.filter((hazard) => isTraffic(hazard)),
    state.vehicle.lateralMm,
    SCAN_PAD_MM,
  );
  const blockedDodge =
    staticThreats.some((hazard) => !clearsHazard(hazard, state.vehicle.lateralMm, SCAN_PAD_MM)) &&
    !staticThreats.every((hazard) => clearsHazard(hazard, target, SCAN_PAD_MM)) &&
    !trafficClear;
  const look = world.sampleRoad(state.vehicle.sMm + 18_000);
  const tightCurve =
    Math.abs(sample.curvatureMilliDegPerM) > 320 || Math.abs(look.curvatureMilliDegPerM) > 320;
  const headingTowardSea = state.vehicle.headingMilliDeg * sample.seaSide > 600;
  const brake =
    (stillNeedSea &&
      state.vehicle.speedMmPerTick > 250 &&
      state.vehicle.headingMilliDeg * sample.seaSide > 1_600) ||
    (crossingToWall && state.vehicle.speedMmPerTick > 200) ||
    (wallRecover && state.vehicle.speedMmPerTick > 200) ||
    (blockedDodge && state.vehicle.speedMmPerTick > 180) ||
    (tightCurve && seaEdge > 700 && headingTowardSea && state.vehicle.speedMmPerTick > 200) ||
    (seaEdge > 900 && headingTowardSea && state.vehicle.speedMmPerTick > 190) ||
    (blockedTruck &&
      blockedTruck.sMm - state.vehicle.sMm < 16_000 &&
      !clearsHazard(blockedTruck, state.vehicle.lateralMm, SCAN_PAD_MM) &&
      state.vehicle.speedMmPerTick > 140)
      ? 80
      : 0;
  const input = followCliffRoadInput(state, world, target);
  if (
    !stillNeedSea &&
    state.vehicle.lateralMm * sample.seaSide > 500 &&
    state.vehicle.headingMilliDeg * sample.seaSide > 800
  ) {
    return { steer: -sample.seaSide * 100, brake };
  }
  if (
    state.vehicle.lateralMm * sample.seaSide > 700 &&
    state.vehicle.headingMilliDeg * sample.seaSide > 1_800
  ) {
    return { steer: -sample.seaSide * 100, brake };
  }
  if (
    clearsAll(threats, state.vehicle.lateralMm, 0) &&
    state.vehicle.lateralMm * sample.wallSide > 800 &&
    state.vehicle.headingMilliDeg * sample.wallSide > 600
  ) {
    return { steer: -sample.wallSide * 100, brake };
  }
  if (
    state.vehicle.lateralMm * sample.wallSide >
      sample.halfWidthMm + sample.shoulderMm - CAR_HALF_MM - 700 &&
    state.vehicle.headingMilliDeg * sample.wallSide > 2_400
  ) {
    return { steer: -sample.wallSide * 80, brake };
  }
  return { steer: input.steer, brake };
}