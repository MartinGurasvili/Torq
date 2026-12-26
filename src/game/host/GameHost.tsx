"use client";

import { Speedometer } from "./Speedometer";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type PointerEvent } from "react";
import type { SimModule } from "@/contracts/sim";
import type { createDriveStage } from "./driveStage";
import type { DriveHud, DriveLoopHandle } from "@/game/host/runDriveLoop";
import { bindKeyboard, emptyControls, type ControlState } from "@/game/input/controls";
import { formatKm } from "@/lib/money";
import { percentForDistanceMm } from "@/server/rewards/campaign";
import "./expedition-drive.css";

type RunSession = {
  id: string;
  seed: number;
  simVersion: string;
  startMm: number;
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
  const stage = useRef<Awaited<ReturnType<typeof createDriveStage>> | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const [status, setStatus] = useState("Surveying the route");
  const [playing, setPlaying] = useState(false);
  const [ready, setReady] = useState(false);
  const [booting, setBooting] = useState(false);
  const [fallback, setFallback] = useState<string | null>(null);
  const [paused, setPaused] = useState(false);
  const [bestMm, setBestMm] = useState(() => (typeof window === "undefined" ? 0 : readBestMm()));
  const [hud, setHud] = useState<DriveHud>({
    route: "",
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
  const [confettiEjected, setConfettiEjected] = useState(false);
  const [confettiEjecting, setConfettiEjecting] = useState(false);
  const session = useRef<RunSession | null>(null);
  const pausedRef = useRef(false);
  const playerControl = useRef(false);
  const loop = useRef<DriveLoopHandle | null>(null);
  const starting = useRef(false);
  const finishing = useRef(false);

  useEffect(() => {
    let disposed = false;
    const canvas = canvasRef.current;
    async function prepare() {
      try {
        if (!canvas || (!("gpu" in navigator) && !webglAvailable())) throw new Error("Graphics unavailable");
        const [sim, module] = await Promise.all([loadSim(), import("./driveStage")]);
        if (disposed || !sim) {
          if (!disposed) throw new Error("Simulation unavailable");
          return;
        }
        setStatus("Preparing the TORQ-90");
        const mounted = await module.createDriveStage(canvas, sim);
        if (disposed) return mounted.dispose();
        stage.current = mounted;
        setLoaded(true);
      } catch {
        if (!disposed) setFallback("The 3D pass could not load. Retry or use the route book.");
      }
    }
    void prepare();
    return () => {
      disposed = true;
      void loop.current?.stop();
      loop.current = null;
      stage.current?.dispose();
      stage.current = null;
    };
  }, [attempt]);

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
        if (!playerControl.current) return;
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
    void loop.current?.stop();
    loop.current = null;
    session.current = null;
    setFallback("The route has changed. Start a fresh drive.");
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
    const mounted = stage.current;
    if (!mounted) {
      setFallback(null);
      setAttempt(n => n + 1);
      return;
    }
    const fromPreview = !result && !session.current;
    starting.current = true;
    setBooting(true);
    if (loop.current) {
      await loop.current.stop();
      loop.current = null;
    }
    setStatus("Entering");
    setResult(null);
    setPlaying(false);
    setReady(false);
    setFallback(null);
    setPaused(false);
    pausedRef.current = false;
    clearAllControls();
    try {
      const sim = await loadSim();
      if (!sim) {
        setFallback("The drive simulation could not load. Try again or use the route book.");
        return;
      }
      const transition = fromPreview ? mounted.enter() : null;
      const response = await fetch("/api/v1/runs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "drive", restartOf: result?.runId, startMm: transition?.startMm }),
      });
      const payload = (await response.json()) as { data?: RunSession; error?: { message: string } };
      if (!payload.data) {
        setFallback(payload.error?.message ?? "The run could not start.");
        return;
      }
      if (stage.current !== mounted) return;
      const { runDriveLoop } = await import("./runDriveLoop");
      if (stage.current !== mounted) return;
      if (transition && !(await transition.finished)) return;
      if (!canvasRef.current || stage.current !== mounted) return;
      session.current = payload.data;
      setPlaying(true);
      playerControl.current = false;
      setStatus("3");
      loop.current = await runDriveLoop({
        canvas: canvasRef.current,
        renderer: mounted.renderer,
        routeFor: mounted.routeFor,
        onReady: () => {
          clearAllControls();
          setReady(true);
          setStatus("Drive");
        },
        onImpact: () => {
          setStatus("Impact");
          setReady(false);
          clearAllControls();
          setConfettiEjecting(true);
        },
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
          if (next.percent > 0 && !confettiEjected) {
            setConfettiEjected(true);
          }
        },
        onCrash: (distanceMm) => {
          if (session.current) {
            void finish(session.current.id, distanceMm);
          }
          setConfettiEjecting(true);
        },
        onStaleSim: () => {
          offerFreshRun();
        },
      });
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
  const showStart = !playing && !result && !booting && (loaded || fallback);
  const showCount = playing && !ready && !result && /^[123]$/.test(status);

  return (
    <div className={`expedition-stage${playing || result ? " is-playing" : ""}`}>
      <canvas ref={canvasRef} className="expedition-canvas" aria-label="TORQ-90 on Alpine Pass" />
      {!loaded && !fallback && (
        <div className="drive-survey torq-mono" role="status">
          <span>Alpine Pass &nbsp; / &nbsp; 01</span>
          <svg viewBox="0 0 320 86" aria-hidden="true">
            <path d="M0 74 31 58 52 61 96 22 115 35 153 6 174 31 191 24 242 63 270 51 320 78" />
            <path d="M0 80 Q160 73 131 60 T198 43 T178 31" />
          </svg>
          <span>{status}…</span>
        </div>
      )}
      {showHud ? (
        <div className="expedition-hud torq-mono" style={{ top: "8px", left: "8px" }}>
          {/* Timeline with progress */}
          <div className="timeline">
            {hud.intro && <div className="intro-marker" data-intro>{hud.intro}</div>}
            <div className="timeline-progress" style={{ width: `${Math.min(100, (hud.distanceMm / 1_000_000) * 100)}%` }}>
              <div className="timeline-fill" style={{ width: `${Math.min(100, (hud.distanceMm / 1_000_000) * 100)}%` }}></div>
            </div>
            <div className="timeline-points">
              {Array.from({ length: 5 }, (_, i) => {
                const threshold = (i + 1) * 200_000;
                const passed = hud.distanceMm >= threshold;
                const earnedDiscount = hud.percent >= ((i + 1) * 5);
                return (
                  <div key={i} className={`timeline-dot ${passed ? '' : 'empty'}`} style={{ discount: earnedDiscount ? '#7eff98' : '#d9d9d9' }}>
                    {passed && <span className="completed" data-discount={earnedDiscount}>%{((i + 1) * 5)}%</span>}
                  </div>
                );
              })}
            </div>
          </div>
          <Speedometer speed={hud.speed} />
          <div className="hud-stats">
            <div className="hud-stat">
              <em>Distance</em>
              <strong>{formatKm(hud.distanceMm)}</strong>
            </div>
            <div className="hud-stat">
              <em>Best</em>
              <strong>{formatKm(bestMm)}</strong>
            </div>
          </div>
          {hud.warning ? <strong className="expedition-warning">{hud.warning}</strong> : null}
          {showHud && hud.percent > 0 && (
            <div key={hud.percent} className="pass-reward torq-mono" role="status">
              <svg width="42" height="30" viewBox="0 0 42 30" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
                <path d="M1 26 12 9l5 7L25 3l16 23H1Zm12 0 5-10m1-3 5 2 3-4 6 4" />
              </svg>
              <span>Discount earned<strong>{hud.percent}% off</strong></span>
              <Confetti />
            </div>
          )}
        </div>
      ) : null}
      {showStart ? (
        <div className="expedition-start">
          <p className="torq-kicker">Alpine Pass</p>
          <p role={fallback ? "alert" : undefined}>{fallback ?? "Drive the pass to earn up to 25% off."}</p>
          <button type="button" className="torq-btn torq-btn-solid" onClick={() => void start()}>
            {fallback ? "Retry drive" : "Drive"}
          </button>
          {fallback ? (
            <Link className="torq-btn torq-btn-solid" href="/expedition/route-book">
              Earn without driving
            </Link>
          ) : null}
        </div>
      ) : null}
      {showHud ? (
        <div className="expedition-controls" style={{ display: "none" }}>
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
          <p key={status} className="expedition-count">{status}</p>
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