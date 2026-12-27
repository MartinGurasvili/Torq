import type { SimModule } from "@/contracts/sim";
import { createRenderer } from "@/game/render/createRenderer";
import { CAPE_SEED, EXPEDITION_4X4, ROLL_IN_LIMIT_MM, TICK_HZ } from "@/game/definitions";
import { ORBIT_MS, orbitBlend } from "./introCountdown";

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
  let station = 92000;
  let previous = performance.now();
  let frame = 0;
  const speed = EXPEDITION_4X4.startSpeedMmPerTick;
  const mmPerMs = speed * TICK_HZ / 1000;
  const orbitDistance = mmPerMs * ORBIT_MS;
  let orbitMs = 0;
  let orbitStartedAt = 0;
  let transition: { startMm: number; finished: Promise<boolean> } | undefined;
  let start: ReturnType<SimModule["createInitialState"]> | undefined;
  let resolve: ((completed: boolean) => void) | undefined;
  const fit = () => renderer.resize(Math.max(canvas.clientWidth, 1), Math.max(canvas.clientHeight, 1));
  const resize = new ResizeObserver(fit);
  const draw = (now: number) => {
    const elapsed = Math.max(0, Math.min(100, now - previous));
    previous = now;
    const dt = document.hidden || reduced ? 0 : elapsed;
    if (transition) {
      orbitMs = Math.min(ORBIT_MS, Math.max(0, now - orbitStartedAt));
      station = transition.startMm - (ORBIT_MS - orbitMs) * mmPerMs;
    } else {
      // Loop the unscored establishing shot instead of braking at the lookout.
      // Always reserve enough road to finish the orbit inside the server limit.
      station += dt * mmPerMs;
      if (station + orbitDistance > ROLL_IN_LIMIT_MM) station -= 320_000;
    }
    const preview = orbitBlend(orbitMs);
    try {
      renderer.render(state, { ...pose, speedMmPerTick: speed, sMm: Math.round(station) }, world, undefined, { preview });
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
    } else if (!reduced) frame = requestAnimationFrame(draw);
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
    routeFor(nextSeed: number, version: string, startMm = 0) {
      if (world.seed !== nextSeed || world.simVersion !== version) {
        world = sim.createWorld(nextSeed, version);
        start = undefined;
      }
      // sim.step is immutable; keep only the pristine start, never the run tail.
      if (start?.vehicle.sMm !== startMm) {
        start = sim.createInitialState({ seed: nextSeed, simVersion: version, startMm });
      }
      return { world, start };
    },
    enter() {
      if (transition) return transition;
      if (reduced || new URLSearchParams(location.search).has("shot")) {
        cancelAnimationFrame(frame);
        resize.disconnect();
        return { startMm: Math.round(station), finished: Promise.resolve(true) };
      }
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