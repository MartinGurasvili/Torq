import type { ReplayChunk, SimInput, SimModule, SimState, WorldView } from "@/contracts/sim";
import { captureDriveInput } from "@/game/host/captureDrive";
import { quantizeInput, type ControlState } from "@/game/input/controls";
import { createRenderer } from "@/game/render/createRenderer";
import { INTRO_HANDOVER_TICK } from "@/game/definitions";
import { escapeSideLabel } from "@/game/host/hazardWarning";
import { introCountdown } from "@/game/host/introCountdown";
import { introDriveInput } from "@/game/sim/intro";
import { nextThresholdMm, percentForDistanceMm } from "@/server/rewards/campaign";

export type DriveHud = {
  speed: number;
  distanceMm: number;
  percent: number;
  nextMm: number | null;
  warning: string | null;
  tick: number;
  intro: "3" | "2" | "1" | null;
};

export type DriveLoopHandle = {
  stop: () => Promise<{ distanceMm: number }>;
};

export type DriveMetrics = {
  triangles: number;
  calls: number;
  frameMs: number;
};

declare global {
  interface Window {
    __torqDriveMetrics?: DriveMetrics;
    __torqDriveTick?: number;
  }
}

const BIOME_CAPTURE_MM: Record<string, number> = {
  highlands: 0,
  pine: 2_000_000,
  rocky: 5_000_000,
  alpine: 8_000_000,
};

export async function runDriveLoop(args: {
  canvas: HTMLCanvasElement;
  sim: SimModule;
  run: { id: string; seed: number; simVersion: string };
  controls: { current: ControlState };
  paused: { current: boolean };
  playerControl: { current: boolean };
  onHud: (hud: DriveHud) => void;
  onCrash: (distanceMm: number) => void;
  onStaleSim?: () => void;
}): Promise<DriveLoopHandle> {
  const renderer = await createRenderer(args.canvas);
  const params = new URLSearchParams(window.location.search);
  const shotMode = params.get("shot") === "1";
  const seedParam = Number(params.get("seed"));
  const fromMm = Number(params.get("from") ?? "0");
  const seed = shotMode && Number.isFinite(seedParam) ? seedParam >>> 0 : args.run.seed;
  const world: WorldView = args.sim.createWorld(seed, args.run.simVersion);
  let prev: SimState = args.sim.createInitialState({ seed, simVersion: args.run.simVersion });
  let next = prev;
  let acc = 0;
  let last = performance.now();
  let seq = 1;
  let chunkStart = 0;
  let changes: ReplayChunk["changes"] = [{ tick: 0, steer: 0, brake: 0 }];
  let lastInput: SimInput = { steer: 0, brake: 0 };
  let pauses: ReplayChunk["pauses"] = [];
  let pauseStart: number | null = null;
  let frame = 0;
  let stopped = false;
  let flushing: Promise<void> = Promise.resolve();

  const captureBiome = params.get("capture");
  const captureTarget = captureBiome ? BIOME_CAPTURE_MM[captureBiome] : undefined;
  const captureDrive = Boolean(captureBiome);
  const handoverTick = args.sim.INTRO_HANDOVER_TICK ?? INTRO_HANDOVER_TICK;
  const driveIntro = args.sim.introDriveInput ?? introDriveInput;
  const skipIntro = shotMode && fromMm > 0;
  const introInput = (state: SimState) => driveIntro(state, world);

  const resize = () => {
    const parent = args.canvas.parentElement;
    const width = parent?.clientWidth ?? args.canvas.clientWidth ?? 390;
    const height = parent?.clientHeight ?? args.canvas.clientHeight ?? 640;
    if (width < 2 || height < 2) {
      return;
    }
    renderer.resize(width, height);
  };
  resize();
  window.addEventListener("resize", resize);
  window.visualViewport?.addEventListener("resize", resize);
  const stage = args.canvas.parentElement;
  const observer = stage && typeof ResizeObserver !== "undefined" ? new ResizeObserver(resize) : null;
  if (stage && observer) {
    observer.observe(stage);
  }

  const closePause = (endTick: number) => {
    if (pauseStart === null) {
      return;
    }
    if (endTick >= pauseStart) {
      pauses.push({ startTick: pauseStart, endTick });
    }
    pauseStart = null;
  };

  const sendChunk = (lastTick: number) => {
    if (lastTick <= chunkStart || shotMode) {
      return Promise.resolve();
    }
    closePause(lastTick - 1);
    const chunk: ReplayChunk = {
      firstTick: chunkStart,
      lastTick,
      changes,
      pauses,
    };
    const sequence = seq;
    seq += 1;
    chunkStart = lastTick;
    changes = [{ tick: lastTick, ...lastInput }];
    pauses = [];
    if (args.paused.current) {
      pauseStart = lastTick;
    }
    // The server accepts chunks in sequence. Start the next PUT only after the
    // previous one finishes, otherwise a fast frame can deliver seq+1 first.
    const request = flushing.then(async () => {
      const response = await fetch(`/api/v1/runs/${args.run.id}/chunks/${sequence}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(chunk),
      });
      const payload = (await response.json().catch(() => null)) as {
        error?: { code?: string };
      } | null;
      if (payload?.error?.code === "SIM_VERSION_MISMATCH") {
        stopped = true;
        cancelAnimationFrame(frame);
        args.onStaleSim?.();
      }
    });
    flushing = request.then(
      () => undefined,
      () => undefined,
    );
    return request;
  };

  if (shotMode && fromMm > 0) {
    while (next.vehicle.sMm < fromMm && !next.vehicle.crashed && next.tick < 60 * 60 * 12) {
      const input = captureDrive ? captureDriveInput(next, world) : introInput(next);
      prev = next;
      next = args.sim.step(next, input, world);
    }
  }

  if (captureTarget && captureTarget > 0) {
    let stalled = 0;
    while (next.vehicle.sMm < captureTarget && !next.vehicle.crashed && next.tick < 60 * 60 * 12) {
      const input = captureDriveInput(next, world);
      if (input.steer !== lastInput.steer || input.brake !== lastInput.brake) {
        changes.push({ tick: next.tick, ...input });
        lastInput = input;
      }
      prev = next;
      next = args.sim.step(next, input, world);
      stalled = next.vehicle.speedMmPerTick === 0 ? stalled + 1 : 0;
      if (stalled > 90) {
        break;
      }
      if (next.tick - chunkStart >= 180) {
        void sendChunk(next.tick);
      }
    }
  }

  const warningFor = (state: SimState) => {
    const avalanche = state.hazards.find((hazard) => hazard.kind === "avalanche" && (hazard.warning || hazard.active));
    if (avalanche?.active) {
      return `Avalanche on the pass — hold the ${escapeSideLabel(avalanche.escapeLateralMm)} shoulder`;
    }
    if (avalanche) {
      return `Avalanche warning — move to the ${escapeSideLabel(avalanche.escapeLateralMm)} shoulder`;
    }
    const rockfall = state.hazards.find((hazard) => hazard.kind === "rockfall" && (hazard.warning || hazard.active));
    if (rockfall) {
      return `Rockfall ahead — steer ${escapeSideLabel(rockfall.escapeLateralMm)}`;
    }
    const tree = state.hazards.find((hazard) => hazard.kind === "tree" && (hazard.warning || hazard.active));
    if (tree) {
      return `Fallen tree ahead — steer ${escapeSideLabel(tree.escapeLateralMm)}`;
    }
    const sample = world.sampleRoad(state.vehicle.sMm);
    if (Math.abs(state.vehicle.lateralMm) > sample.halfWidthMm) {
      return "Shoulder — the car is slowing, steer back onto the pass";
    }
    const traffic = state.hazards.find((hazard) => (hazard.kind === "truck" || hazard.kind === "oncoming") && hazard.warning);
    if (traffic) {
      const side = escapeSideLabel(traffic.escapeLateralMm);
      return traffic.kind === "truck" ? `Slower truck ahead — steer ${side}` : `Oncoming traffic — steer ${side}`;
    }
    return null;
  };

  const tick = (now: number) => {
    if (stopped) {
      return;
    }
    // Catch up after slow frames so a hitch does not put the pass into slow motion.
    // Cap leftover time so a long stall cannot spiral into hundreds of steps.
    const dt = Math.min(2000, now - last);
    last = now;
    acc += dt;
    let steps = 0;
    while (acc >= 1000 / 60 && steps < 120) {
      steps += 1;
      if (args.paused.current) {
        if (pauseStart === null) {
          pauseStart = next.tick;
        }
        prev = next;
        next = {
          ...next,
          tick: next.tick + 1,
          vehicle: { ...next.vehicle },
          traffic: next.traffic.map((actor) => ({ ...actor })),
          hazards: next.hazards.map((hazard) => ({ ...hazard })),
        };
      } else {
        closePause(next.tick - 1);
        const input = captureDrive
          ? captureDriveInput(next, world)
          : !skipIntro && next.tick < handoverTick
            ? introInput(next)
            : args.playerControl.current
              ? quantizeInput(args.controls.current)
              : introInput(next);
        if (input.steer !== lastInput.steer || input.brake !== lastInput.brake) {
          changes.push({ tick: next.tick, ...input });
          lastInput = input;
        }
        prev = next;
        next = args.sim.step(next, input, world);
      }
      acc -= 1000 / 60;
      if (next.tick - chunkStart >= 60) {
        void sendChunk(next.tick);
      }
    }
    if (steps === 120) {
      acc = 0;
    }
    const pose = args.sim.interpolate(prev, next, Math.min(1, acc / (1000 / 60)));
    renderer.render(next, pose, world, { steer: lastInput.steer });
    window.__torqDriveMetrics = renderer.metrics();
    window.__torqDriveTick = next.tick;
    const distanceMm = args.sim.creditedDistanceMm(next);
    const targetSpeed = (next.vehicle.speedMmPerTick * 60 * 3600) / 1_000_000;
    args.onHud({
      speed: Math.round(targetSpeed),
      distanceMm,
      percent: percentForDistanceMm(distanceMm),
      nextMm: nextThresholdMm(distanceMm),
      warning: warningFor(next),
      tick: next.tick,
      intro: skipIntro ? null : introCountdown(next.tick, handoverTick),
    });
    if (next.vehicle.crashed) {
      stopped = true;
      cancelAnimationFrame(frame);
      args.onCrash(distanceMm);
      return;
    }
    frame = requestAnimationFrame(tick);
  };
  frame = requestAnimationFrame(tick);

  return {
    async stop() {
      stopped = true;
      cancelAnimationFrame(frame);
      await sendChunk(next.tick);
      await flushing;
      renderer.dispose();
      window.removeEventListener("resize", resize);
      window.visualViewport?.removeEventListener("resize", resize);
      observer?.disconnect();
      delete window.__torqDriveMetrics;
      delete window.__torqDriveTick;
      return { distanceMm: args.sim.creditedDistanceMm(next) };
    },
  };
}
