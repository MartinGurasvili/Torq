"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type PointerEvent } from "react";
import type { SimModule } from "@/contracts/sim";
import { INTRO_HANDOVER_TICK } from "@/game/definitions";
import type { DriveHud, DriveLoopHandle } from "@/game/host/runDriveLoop";
import { bindKeyboard, emptyControls, type ControlState } from "@/game/input/controls";
import { formatKm } from "@/lib/money";
import { percentForDistanceMm } from "@/server/rewards/campaign";
import "./expedition-drive.css";

type RunSession = {
  id: string;
  seed: number;
  simVersion: string;
};

const BEST_KEY = "torq_best_mm";
const CLAIM_MIN_MM = 500_000;

function readBestMm() {
  try {
    const raw = window.localStorage.getItem(BEST_KEY);
    const value = raw ? Number(raw) : 0;
    return Number.isFinite(value) ? value : 0;
  } catch {
    return 0;
  }
}

function writeBestMm(distanceMm: number) {
  try {
    const current = readBestMm();
    if (distanceMm > current) {
      window.localStorage.setItem(BEST_KEY, String(Math.round(distanceMm)));
    }
  } catch {
    // Private mode can refuse storage; the HUD still shows this run.
  }
}

function webglAvailable() {
  try {
    const probe = document.createElement("canvas");
    return Boolean(probe.getContext("webgl2") ?? probe.getContext("webgl"));
  } catch {
    return false;
  }
}

function capturePointer(event: PointerEvent<HTMLButtonElement>) {
  try {
    event.currentTarget.setPointerCapture(event.pointerId);
  } catch {
    // Some browsers refuse capture; pointerup on the button still clears the hold.
  }
}

function releasePointer(event: PointerEvent<HTMLButtonElement>) {
  try {
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  } catch {
    // Capture may already be gone after cancel.
  }
}

export function GameHost() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [status, setStatus] = useState("Poster ready.");
  const [playing, setPlaying] = useState(false);
  const [ready, setReady] = useState(false);
  const [booting, setBooting] = useState(false);
  const [fallback, setFallback] = useState<string | null>(null);
  const [paused, setPaused] = useState(false);
  const [bestMm, setBestMm] = useState(() => (typeof window === "undefined" ? 0 : readBestMm()));
  const [hud, setHud] = useState<DriveHud>({
    speed: 0,
    distanceMm: 0,
    percent: 0,
    nextMm: 500_000,
    warning: null,
    tick: 0,
    intro: null,
  });
  const [result, setResult] = useState<{ runId: string; highWaterMm: number; percent: number } | null>(null);
  const controls = useRef<ControlState>(emptyControls());
  const keys = useRef<ControlState>(emptyControls());
  const holds = useRef({
    left: new Set<number>(),
    right: new Set<number>(),
    brake: new Set<number>(),
  });
  const session = useRef<RunSession | null>(null);
  const pausedRef = useRef(false);
  const playerControl = useRef(false);
  const loop = useRef<DriveLoopHandle | null>(null);
  const starting = useRef(false);
  const finishing = useRef(false);

  function mergeControls() {
    if (pausedRef.current) {
      controls.current = emptyControls();
      return;
    }
    controls.current = {
      left: keys.current.left || holds.current.left.size > 0,
      right: keys.current.right || holds.current.right.size > 0,
      brake: keys.current.brake || holds.current.brake.size > 0,
    };
  }

  function clearPointerHolds() {
    holds.current.left.clear();
    holds.current.right.clear();
    holds.current.brake.clear();
    mergeControls();
  }

  function clearAllControls() {
    keys.current = emptyControls();
    holds.current.left.clear();
    holds.current.right.clear();
    holds.current.brake.clear();
    controls.current = emptyControls();
  }

  function pressHold(key: "left" | "right" | "brake", pointerId: number) {
    if (pausedRef.current) {
      clearPointerHolds();
      return;
    }
    holds.current[key].add(pointerId);
    mergeControls();
  }

  function releasePointerId(pointerId: number) {
    holds.current.left.delete(pointerId);
    holds.current.right.delete(pointerId);
    holds.current.brake.delete(pointerId);
    if (pausedRef.current) {
      clearPointerHolds();
      return;
    }
    mergeControls();
  }

  useEffect(() => {
    pausedRef.current = paused;
    if (paused) {
      holds.current.left.clear();
      holds.current.right.clear();
      holds.current.brake.clear();
      controls.current = emptyControls();
      return;
    }
    mergeControls();
  }, [paused]);

  useEffect(() => {
    return bindKeyboard(
      window,
      (next) => {
        keys.current = next;
        mergeControls();
      },
      () => keys.current,
    );
  }, []);

  useEffect(() => {
    const releaseHolds = (event: globalThis.PointerEvent) => {
      holds.current.left.delete(event.pointerId);
      holds.current.right.delete(event.pointerId);
      holds.current.brake.delete(event.pointerId);
      if (pausedRef.current) {
        holds.current.left.clear();
        holds.current.right.clear();
        holds.current.brake.clear();
        controls.current = emptyControls();
        return;
      }
      controls.current = {
        left: keys.current.left || holds.current.left.size > 0,
        right: keys.current.right || holds.current.right.size > 0,
        brake: keys.current.brake || holds.current.brake.size > 0,
      };
    };
    window.addEventListener("pointerup", releaseHolds);
    window.addEventListener("pointercancel", releaseHolds);
    return () => {
      window.removeEventListener("pointerup", releaseHolds);
      window.removeEventListener("pointercancel", releaseHolds);
    };
  }, []);

  const offerFreshRun = useCallback(() => {
    loop.current = null;
    session.current = null;
    finishing.current = false;
    starting.current = false;
    setBooting(false);
    setPlaying(false);
    setReady(false);
    setPaused(false);
    setResult(null);
    setStatus("This run used an older drive simulation. Start a fresh run.");
  }, []);

  const finish = useCallback(async (runId: string, distanceMm: number) => {
    if (finishing.current) {
      return;
    }
    finishing.current = true;
    clearAllControls();
    try {
      const stopped = await loop.current?.stop();
      loop.current = null;
      const highWater = stopped?.distanceMm ?? distanceMm;
      const finished = await fetch(`/api/v1/runs/${runId}/finish`, { method: "POST" });
      const finishPayload = (await finished.json().catch(() => null)) as {
        data?: unknown;
        error?: { code?: string; message?: string };
      } | null;
      if (finishPayload?.error?.code === "SIM_VERSION_MISMATCH") {
        offerFreshRun();
        return;
      }
      writeBestMm(highWater);
      setBestMm(readBestMm());
      let claimedHighWater = highWater;
      let claimedPercent: number = percentForDistanceMm(highWater);
      if (highWater >= CLAIM_MIN_MM) {
        const claim = await fetch(`/api/v1/runs/${runId}/claim`, { method: "POST" });
        const payload = (await claim.json().catch(() => null)) as {
          data?: { percent: number; highWaterMm: number };
          error?: { code?: string };
        } | null;
        if (payload?.error?.code === "SIM_VERSION_MISMATCH") {
          offerFreshRun();
          return;
        }
        if (payload?.data) {
          claimedHighWater = payload.data.highWaterMm;
          claimedPercent = payload.data.percent;
        }
      }
      setPaused(false);
      setReady(false);
      setPlaying(true);
      setBooting(false);
      setResult({
        runId,
        highWaterMm: claimedHighWater,
        percent: claimedPercent,
      });
      setStatus(
        claimedPercent > 0
          ? "Run finished."
          : "Run finished. Drive at least 500 m to claim a mock reward.",
      );
    } catch {
      setPaused(false);
      setReady(false);
      setResult({
        runId,
        highWaterMm: distanceMm,
        percent: percentForDistanceMm(distanceMm),
      });
      setStatus("The run ended, but the result could not be saved. Restart to drive again.");
    } finally {
      finishing.current = false;
    }
  }, [offerFreshRun]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
        if (event.key === "p" || event.key === "P" || event.key === "Escape") {
          if (playing && ready && !result) {
            setPaused((value) => !value);
          }
        }
        if ((event.key === "f" || event.key === "F") && playing && ready && !result && session.current) {
          void finish(session.current.id, hud.distanceMm);
        }
    };
    const onHide = () => {
      if (document.hidden && playing && ready && !result) {
        setPaused(true);
      }
    };
    window.addEventListener("keydown", onKey);
    document.addEventListener("visibilitychange", onHide);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("visibilitychange", onHide);
    };
  }, [playing, ready, result, hud.distanceMm, finish]);

  async function start() {
    if (starting.current || finishing.current) {
      return;
    }
    starting.current = true;
    setBooting(true);
    if (loop.current) {
      await loop.current.stop();
      loop.current = null;
    }
    setStatus("Loading the pass…");
    setResult(null);
    setPlaying(false);
    setReady(false);
    setFallback(null);
    setPaused(false);
    pausedRef.current = false;
    clearAllControls();
    try {
      if (!webglAvailable()) {
        setFallback("This browser cannot open the 3D pass. Use the route book or shop.");
        setStatus("WebGL is unavailable.");
        return;
      }
      const sim = await loadSim();
      if (!sim) {
        setStatus("The drive simulation is not available yet. Use the route book or shop.");
        return;
      }
      const response = await fetch("/api/v1/runs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "drive" }),
      });
      const payload = (await response.json()) as { data?: RunSession; error?: { message: string } };
      if (!payload.data) {
        setStatus(payload.error?.message ?? "The run could not start.");
        return;
      }
      session.current = payload.data;
      setPaused(false);
      pausedRef.current = false;
      setStatus("Loading the pass…");
      setPlaying(true);
      playerControl.current = false;
      await waitForCanvas(canvasRef);
      if (!canvasRef.current || !session.current) {
        setStatus("The pass could not open. Use the route book or shop.");
        setPlaying(false);
        return;
      }
      const { runDriveLoop } = await import("@/game/host/runDriveLoop");
      loop.current = await runDriveLoop({
        canvas: canvasRef.current,
        sim,
        run: session.current,
        controls,
        paused: pausedRef,
        playerControl,
        onHud: (next) => {
          setHud(next);
          if (next.intro) {
            setStatus(next.intro);
          }
          if (next.distanceMm > readBestMm()) {
            writeBestMm(next.distanceMm);
            setBestMm(next.distanceMm);
          }
        },
        onCrash: (distanceMm) => {
          if (session.current) {
            void finish(session.current.id, distanceMm);
          }
        },
        onStaleSim: () => {
          offerFreshRun();
        },
      });
      setStatus("3");
      await waitForHandover(() => playerControl.current);
      playerControl.current = true;
      setReady(true);
      setStatus("Drive");
    } catch {
      if (loop.current) {
        await loop.current.stop().catch(() => undefined);
        loop.current = null;
      }
      setPlaying(false);
      setReady(false);
      setFallback("The 3D pass could not start. Use the route book or shop.");
      setStatus("The drive renderer is unavailable.");
    } finally {
      starting.current = false;
      setBooting(false);
    }
  }

  const showHud = playing && ready && !result;
  const showStart = !playing && !result && !booting;
  const showCount = booting || (playing && !ready && !result);

  return (
    <div className={`expedition-stage${playing || result ? " is-playing" : ""}`}>
      {playing || result ? (
        <canvas ref={canvasRef} className="expedition-canvas" />
      ) : (
        <figure className="expedition-poster">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/game/bracken-pass.png"
            alt="Bracken parked expedition 4x4 on the mountain pass."
            width={1600}
            height={900}
          />
        </figure>
      )}
      {showHud ? (
        <div className="expedition-hud torq-mono">
          <div className="expedition-speedo" aria-label={`Speed ${hud.speed} km/h`}>
            <svg viewBox="0 0 120 78" aria-hidden="true">
              <path d="M14 64 A46 46 0 0 1 106 64" />
              <path
                className="expedition-speedo-value"
                d="M14 64 A46 46 0 0 1 106 64"
                pathLength={100}
                strokeDasharray={`${Math.min(100, (hud.speed / 90) * 100)} 100`}
              />
            </svg>
            <strong>{hud.speed}</strong>
            <em>km/h</em>
          </div>
          <div className="expedition-stat">
            <em>Distance</em>
            <strong>{formatKm(hud.distanceMm)}</strong>
          </div>
          <div className="expedition-stat">
            <em>Best</em>
            <strong>{formatKm(bestMm)}</strong>
          </div>
          <div className="expedition-goal">
            <em>Tier</em>
            <strong>{hud.percent}% earned</strong>
            <span className="expedition-goal-track">
              <span style={{ width: `${Math.min(100, (hud.percent / 25) * 100)}%` }} />
            </span>
          </div>
          <div className="expedition-goal expedition-goal-next">
            <em>Next</em>
            <strong>{hud.nextMm ? `${formatKm(Math.max(0, hud.nextMm - hud.distanceMm))} to go` : "Cap reached"}</strong>
            <span className="expedition-goal-track">
              <span
                style={{
                  width: `${
                    hud.nextMm
                      ? Math.min(100, Math.max(8, (hud.distanceMm / hud.nextMm) * 100))
                      : 100
                  }%`,
                }}
              />
            </span>
          </div>
          {hud.warning ? <strong className="expedition-warning">{hud.warning}</strong> : null}
        </div>
      ) : null}
      {showStart ? (
        <div className="expedition-start">
          <p className="torq-kicker">Alpine Pass</p>
          <p>{fallback ?? "Drive the pass to earn up to 25% off."}</p>
          {fallback ? (
            <Link className="torq-btn torq-btn-solid" href="/expedition/route-book">
              Earn without driving
            </Link>
          ) : (
            <button type="button" className="torq-btn torq-btn-solid" onClick={() => void start()}>
              Drive
            </button>
          )}
        </div>
      ) : null}
      {showHud ? (
        <div className="expedition-controls">
          <button
            type="button"
            className="torq-btn torq-btn-control"
            onPointerDown={(event) => {
              capturePointer(event);
              pressHold("left", event.pointerId);
            }}
            onPointerUp={(event) => {
              releasePointer(event);
              releasePointerId(event.pointerId);
            }}
            onPointerCancel={(event) => {
              releasePointer(event);
              releasePointerId(event.pointerId);
            }}
            onLostPointerCapture={(event) => {
              releasePointerId(event.pointerId);
            }}
            onPointerLeave={(event) => {
              try {
                if (!event.currentTarget.hasPointerCapture(event.pointerId)) {
                  releasePointerId(event.pointerId);
                }
              } catch {
                releasePointerId(event.pointerId);
              }
            }}
          >
            Left
          </button>
          <button
            type="button"
            className="torq-btn torq-btn-control"
            onPointerDown={(event) => {
              capturePointer(event);
              pressHold("brake", event.pointerId);
            }}
            onPointerUp={(event) => {
              releasePointer(event);
              releasePointerId(event.pointerId);
            }}
            onPointerCancel={(event) => {
              releasePointer(event);
              releasePointerId(event.pointerId);
            }}
            onLostPointerCapture={(event) => {
              releasePointerId(event.pointerId);
            }}
            onPointerLeave={(event) => {
              try {
                if (!event.currentTarget.hasPointerCapture(event.pointerId)) {
                  releasePointerId(event.pointerId);
                }
              } catch {
                releasePointerId(event.pointerId);
              }
            }}
          >
            Brake
          </button>
          <button
            type="button"
            className="torq-btn torq-btn-control"
            onPointerDown={(event) => {
              capturePointer(event);
              pressHold("right", event.pointerId);
            }}
            onPointerUp={(event) => {
              releasePointer(event);
              releasePointerId(event.pointerId);
            }}
            onPointerCancel={(event) => {
              releasePointer(event);
              releasePointerId(event.pointerId);
            }}
            onLostPointerCapture={(event) => {
              releasePointerId(event.pointerId);
            }}
            onPointerLeave={(event) => {
              try {
                if (!event.currentTarget.hasPointerCapture(event.pointerId)) {
                  releasePointerId(event.pointerId);
                }
              } catch {
                releasePointerId(event.pointerId);
              }
            }}
          >
            Right
          </button>
          <button
            type="button"
            className="torq-btn torq-btn-solid"
            onClick={() => {
              clearPointerHolds();
              setPaused((value) => !value);
            }}
          >
            {paused ? "Resume" : "Pause"}
          </button>
          <button
            type="button"
            className="torq-btn torq-btn-solid"
            onClick={() => {
              clearPointerHolds();
              if (session.current) {
                void finish(session.current.id, hud.distanceMm);
              }
            }}
          >
            Finish & claim
          </button>
          <Link className="torq-btn torq-btn-control" href="/shop">
            Shop
          </Link>
        </div>
      ) : null}
      {paused && showHud ? <p className="expedition-paused">Paused</p> : null}
      {showCount ? (
        <div className="expedition-load" role="status" aria-live="polite">
          <p className="torq-kicker">Alpine Pass</p>
          <p className="expedition-count">{status === "3" || status === "2" || status === "1" ? status : "Loading"}</p>
          <p className="expedition-load-copy">
            {status === "3" || status === "2" || status === "1" ? "Starting the drive" : "Loading the pass"}
          </p>
        </div>
      ) : null}
      {result ? (
        <div className="expedition-result">
          <p className="torq-kicker">Alpine Pass</p>
          <p className="expedition-result-copy">
            Run result · Alpine Pass / {formatKm(result.highWaterMm)} / {result.percent}% earned
          </p>
          {result.percent > 0 ? (
            <Link className="torq-btn torq-btn-solid" href="/cart">
              Apply to bag
            </Link>
          ) : (
            <p className="expedition-result-note">Drive at least 500 m to earn a mock reward.</p>
          )}
          <button type="button" className="torq-btn torq-btn-solid" onClick={() => void start()}>
            Restart
          </button>
          <Link className="torq-btn" href="/shop">
            Shop
          </Link>
        </div>
      ) : null}
    </div>
  );
}

async function loadSim(): Promise<SimModule | null> {
  try {
    const loaded = (await import("@/game/sim")) as Partial<SimModule>;
    if (typeof loaded.step === "function" && typeof loaded.createWorld === "function") {
      return loaded as SimModule;
    }
    return null;
  } catch {
    return null;
  }
}

function waitForHandover(isReady: () => boolean): Promise<void> {
  return new Promise((resolve) => {
    const started = performance.now();
    const check = () => {
      const tick = window.__torqDriveTick ?? 0;
      if (tick >= INTRO_HANDOVER_TICK || isReady() || performance.now() - started > 12_000) {
        resolve();
        return;
      }
      requestAnimationFrame(check);
    };
    requestAnimationFrame(check);
  });
}

function waitForCanvas(canvasRef: { current: HTMLCanvasElement | null }): Promise<void> {
  return new Promise((resolve) => {
    const started = performance.now();
    const check = () => {
      if (canvasRef.current || performance.now() - started > 2000) {
        resolve();
        return;
      }
      requestAnimationFrame(check);
    };
    requestAnimationFrame(check);
  });
}
