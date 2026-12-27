import type { SimModule } from "@/contracts/sim";
import { createRenderer } from "@/game/render/createRenderer";
import { CAPE_SEED, EXPEDITION_4X4, ROLL_IN_LIMIT_MM, TICK_HZ } from "@/game/definitions";
import { ORBIT_MS, orbitBlend, PREVIEW_START_MM, previewPose, previewStation } from "./introCountdown";

// One GPU lifetime per mounted canvas. The showcase is purely visual: no
// server session, traffic, reward distance, replay samples or input listeners.
export async function createDriveStage(
  canvas: HTMLCanvasElement,
  sim: SimModule,
  onProgress?: (label: string) => void,
) {
  const renderer = await createRenderer(canvas, onProgress);
  const seed = CAPE_SEED;
  let world = sim.createWorld(seed, sim.SIM_VERSION);
  const initial = sim.createInitialState({ seed, simVersion: sim.SIM_VERSION });
  const state = { ...initial, traffic: [], hazards: [] };
  const pose = sim.interpolate(state, state, 0);
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let travelled = 0;
  let station = PREVIEW_START_MM;
  let previous = performance.now();
  let frame = 0;
  const speed = EXPEDITION_4X4.passStartSpeedMmPerTick;
  const mmPerMs = speed * TICK_HZ / 1000;
  const orbitDistance = mmPerMs * ORBIT_MS;

  let orbitMs = 0;
  let orbitStartedAt = 0;
  let transition: { startMm: number; finished: Promise<boolean> } | undefined;
  let start: ReturnType<SimModule["createInitialState"]> | undefined;
  let resolve: ((completed: boolean) => void) | undefined;
  let width = 0, height = 0, stillFrames = 2;
  const fit = () => {
    const w = Math.max(canvas.clientWidth, 1), h = Math.max(canvas.clientHeight, 1);
    if (w === width && h === height) return false;
    width = w;
    height = h;
    renderer.resize(w, h);
    return true;
  };
  const resize = new ResizeObserver(() => {
    if (fit() && reduced) {
      cancelAnimationFrame(frame);
      stillFrames = 2;
      frame = requestAnimationFrame(draw);
    }
  });
  const draw = (now: number) => {
    const elapsed = Math.max(0, Math.min(100, now - previous));
    previous = now;
    const dt = document.hidden || reduced ? 0 : elapsed;
    if (transition) {
      orbitMs = Math.min(ORBIT_MS, Math.max(0, now - orbitStartedAt));
      station = transition.startMm - (ORBIT_MS - orbitMs) * mmPerMs;
    } else {
      travelled += dt * mmPerMs;
      station = previewStation(travelled);
    }
    const preview = orbitBlend(orbitMs);
    try {
      const steering = previewPose(station, preview);
      renderer.render(state, { ...pose, ...steering, speedMmPerTick: speed, sMm: Math.round(station) }, world,
        { steer: Math.round(steering.headingMilliDeg / 75), brake: 0 }, { preview });
    } catch (error) {
      resize.disconnect();
      if (!resolve) throw error;
      resolve(false);
      resolve = undefined;
      return;
    }
    if (preview === 0) {
      resize.disconnect();
      resolve?.(true);
      resolve = undefined;
    } else if (!reduced || stillFrames-- > 0) frame = requestAnimationFrame(draw);
  };
  try {
    fit();
    draw(previous);
    resize.observe(canvas);
  } catch (error) {
    renderer.dispose();
    throw error;
  }
  return {
    renderer,
    routeFor(nextSeed: number, version: string, startMm = 0, restartGrade: number | null = null) {
      if (world.seed !== nextSeed || world.simVersion !== version) {
        world = sim.createWorld(nextSeed, version);
        start = undefined;
      }
      // sim.step is immutable; keep only the pristine start, never the run tail.
      if (start?.vehicle.sMm !== startMm || start.restartGrade !== restartGrade) {
        start = sim.createInitialState({ seed: nextSeed, simVersion: version, startMm, restartGrade });
      }
      return { world, start };
    },
    enter() {
      if (transition) return transition;
      if (reduced || new URLSearchParams(location.search).has("shot")) {
        cancelAnimationFrame(frame);
        resize.disconnect();
        return { startMm: Math.min(ROLL_IN_LIMIT_MM, Math.round(station)), finished: Promise.resolve(true) };
      }
      // Cut back to the opening bend for the orbit after the showcase has
      // passed the last legal roll-in. Waiting never advances reward distance.
      if (station + orbitDistance > ROLL_IN_LIMIT_MM) station = PREVIEW_START_MM;
      orbitStartedAt = performance.now();
      transition = {
        startMm: Math.round(station + orbitDistance),
        finished: new Promise<boolean>(done => { resolve = done; }),
      };
      return transition;
    },
    dispose() {
      resolve?.(false);
      cancelAnimationFrame(frame);
      resize.disconnect();
      renderer.dispose();
    },
  };
}