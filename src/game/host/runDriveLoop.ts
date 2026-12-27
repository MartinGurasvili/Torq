import type { ReplayChunk, SimInput, SimModule, SimState, WorldView } from "@/contracts/sim";
import { captureDriveInput } from "@/game/host/captureDrive";
import { quantizeInput, type ControlState } from "@/game/input/controls";
import type { RendererHandle } from "@/game/render/createRenderer";
import { INTRO_HANDOVER_TICK } from "@/game/definitions";
import { escapeSideLabel, imminentHazard } from "@/game/host/hazardWarning";
import { routeTrace } from "../render/routeDetail";
import { introCountdown } from "@/game/host/introCountdown";
import { introDriveInput } from "@/game/sim/intro";
import { nextThresholdMm, percentForDistanceMm } from "@/server/rewards/campaign";

export type DriveHud = {
  route: string;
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
  renderer: RendererHandle;
  routeFor: (seed: number, version: string, startMm: number, restartGrade: number | null) => { world: WorldView; start: SimState };
  onReady: () => void;
  onImpact: () => void;
  sim: SimModule;
  run: { id: string; seed: number; simVersion: string; startMm: number; restartGrade: number | null };
  controls: { current: ControlState };
  paused: { current: boolean };
  playerControl: { current: boolean };
  onHud: (hud: DriveHud) => void;
  onCrash: (distanceMm: number) => void;
  onStaleSim?: () => void;
}): Promise<DriveLoopHandle> {
  const renderer = args.renderer;
  const params = new URLSearchParams(window.location.search);
  const shotMode = params.get("shot") === "1";
  const seedParam = Number(params.get("seed"));
  const fromMm = Number(params.get("from") ?? "0");
  const seed = shotMode && Number.isFinite(seedParam) ? seedParam >>> 0 : args.run.seed;
  const { world, start } = args.routeFor(seed, args.run.simVersion,
    shotMode ? 0 : args.run.startMm, shotMode ? null : args.run.restartGrade);
  let prev = start;
  let next = prev;
  let acc = 0;
  let last = performance.now();
  let seq = 1;
  let chunkStart = 0;
  let changes: ReplayChunk["changes"] = [{ tick: 0, steer: 0, brake: 0 }];
  let lastInput: SimInput = { steer: 0, brake: 0 };
  function recordInput(tick: number, input: SimInput) {
    if (input.steer === lastInput.steer && input.brake === lastInput.brake) return;
    // At a chunk boundary the new sample replaces the carried input.
    if (changes.at(-1)?.tick === tick) changes.pop();
    changes.push({ tick, ...input });
    lastInput = input;
  }
  let pauses: ReplayChunk["pauses"] = [];
  let pauseStart: number | null = null;
  let frame = 0;
  let stopped = false;
  let flushing: Promise<void> = Promise.resolve();
  let chunkError: unknown;

  const captureBiome = shotMode ? params.get("capture") : null;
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
    if (lastTick <= chunkStart || shotMode || process.env.NEXT_PUBLIC_DRIVE_PRACTICE === "1") {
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
      if (chunkError) throw chunkError;
      const response = await fetch(`/api/v1/runs/${args.run.id}/chunks/${sequence}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(chunk),
        signal: AbortSignal.timeout(12_000),
      });
      const payload = (await response.json().catch(() => null)) as {
        error?: { code?: string };
      } | null;
      if (payload?.error?.code === "SIM_VERSION_MISMATCH") {
        stopped = true;
        cancelAnimationFrame(frame);
        args.onStaleSim?.();
        return;
      }
      if (!response.ok) throw new Error("Could not save drive progress");
    });
    flushing = request.then(
      () => undefined,
      (error) => { chunkError = error; },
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
      recordInput(next.tick, input);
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
    const hazard = imminentHazard(state);
    if (hazard) {
      const side = escapeSideLabel(hazard.escapeLateralMm);
      switch (hazard.kind) {
        case "avalanche": return `${hazard.active ? "Avalanche" : "Avalanche warning"} — use the ${side} shoulder`;
        case "tree": return `Fallen tree ahead — steer ${side}`;
        case "rockfall": return `Rockfall ahead — steer ${side}`;
        case "truck": return `Slower truck ahead — steer ${side}`;
        case "oncoming": return `Oncoming traffic — steer ${side}`;
      }
    }
    if (Math.abs(state.vehicle.lateralMm) > world.sampleRoad(state.vehicle.sMm).halfWidthMm) {
      return "Shoulder — the car is slowing, steer back onto the pass";
    }
    return null;
  };

  let traceAt = -Infinity;
  let route = "";
  let impactAt: number | undefined;
  const tick = (now: number) => {
    if (stopped) {
      return;
    }
    if (impactAt !== undefined) {
      const seconds = Math.min(0.85, (now - impactAt) / 1000);
      renderer.render(next, args.sim.interpolate(next, next, 1), world, lastInput, { crashSeconds: seconds });
      if (seconds < 0.85) frame = requestAnimationFrame(tick);
      else args.onCrash(args.sim.creditedDistanceMm(next));
      return;
    }
    // Catch up after slow frames so a hitch does not put the pass into slow motion.
    // Cap leftover time so a long stall cannot spiral into hundreds of steps.
    const dt = Math.min(next.tick < handoverTick ? 150 : 2000, Math.max(0, now - last));
    last = now;
    acc += dt;
    let steps = 0;
    while (acc >= 1000 / 60 && steps < 120) {
      if (!args.playerControl.current && (skipIntro || next.tick >= handoverTick)) {
        args.playerControl.current = true;
        args.onReady();
      }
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
        recordInput(next.tick, input);
        prev = next;
        next = args.sim.step(next, input, world);
      }
      acc -= 1000 / 60;
      if (next.tick - chunkStart >= 60) {
        void sendChunk(next.tick);
      }
      if (next.vehicle.crashed) break;
    }
    if (steps === 120) {
      acc = 0;
    }
    const pose = args.sim.interpolate(prev, next, Math.min(1, acc / (1000 / 60)));
    renderer.render(next, pose, world, lastInput);
    window.__torqDriveMetrics = renderer.metrics();
    window.__torqDriveTick = next.tick;
    const distanceMm = args.sim.creditedDistanceMm(next);
    const targetSpeed = (next.vehicle.speedMmPerTick * 60 * 3600) / 1_000_000;
    if (next.vehicle.sMm >= traceAt + 2000) {
      traceAt = next.vehicle.sMm;
      route = routeTrace(world, traceAt);
    }
    args.onHud({
      route,
      speed: Math.round(targetSpeed),
      distanceMm,
      percent: percentForDistanceMm(distanceMm),
      nextMm: nextThresholdMm(distanceMm),
      warning: warningFor(next),
      tick: next.tick,
      intro: skipIntro ? null : introCountdown(next.tick, handoverTick),
    });
    if (next.vehicle.crashed) {
      args.playerControl.current = false;
      impactAt = now;
      args.onImpact();
    }
    frame = requestAnimationFrame(tick);
  };
  frame = requestAnimationFrame(tick);

  return {
    async stop() {
      stopped = true;
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", resize);
      window.visualViewport?.removeEventListener("resize", resize);
      observer?.disconnect();
      delete window.__torqDriveMetrics;
      delete window.__torqDriveTick;
      await sendChunk(next.tick);
      await flushing;
      if (chunkError) throw chunkError;
      return { distanceMm: args.sim.creditedDistanceMm(next) };
    },
  };
}