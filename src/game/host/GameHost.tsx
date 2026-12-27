"use client";

import { CAPE_SEED } from "@/game/definitions";
import { Confetti } from "./Confetti";
import { Speedometer } from "./Speedometer";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type PointerEvent } from "react";
import type { SimModule } from "@/contracts/sim";
import type { createDriveStage } from "./driveStage";
import type { DriveHud, DriveLoopHandle } from "@/game/host/runDriveLoop";
import { bindKeyboard, emptyControls, type ControlState } from "@/game/input/controls";
import { formatKm } from "@/lib/money";
import { THRESHOLDS } from "@/server/rewards/campaign";
import "./expedition-drive.css";

type RunSession = {
  id: string;
  seed: number;
  simVersion: string;
  startMm: number;
  restartGrade: number | null;
};

const practice = process.env.NEXT_PUBLIC_DRIVE_PRACTICE === "1";
const BEST_KEY = "torq_best_mm";
const REQUEST_TIMEOUT_MS = 15_000;
const PREVIEW_TIMEOUT_MS = 30_000;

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

function timelineProgressPercent(distanceMm: number): number {
  if (distanceMm <= 0) return 0;
  const count = THRESHOLDS.length;
  let prevMm = 0;
  for (let i = 0; i < count; i += 1) {
    const tierMm = THRESHOLDS[i]!.mm;
    if (distanceMm <= tierMm) {
      const seg = (distanceMm - prevMm) / (tierMm - prevMm);
      return ((i + seg) / count) * 100;
    }
    prevMm = tierMm;
  }
  return 100;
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
  const [result, setResult] = useState<{
    runId: string;
    highWaterMm: number;
    percent: number;
    projectedPlace: number | null;
    note?: string;
  } | null>(null);
  const [saving, setSaving] = useState(false);
  const resultTitle = useRef<HTMLHeadingElement>(null);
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

  useEffect(() => {
    let disposed = false;
    let expired = false;
    const canvas = canvasRef.current;
    const timeout = window.setTimeout(() => {
      expired = true;
      setFallback("The pass is taking too long to load. Retry or use the route book.");
    }, PREVIEW_TIMEOUT_MS);
    async function prepare() {
      try {
        if (!canvas || (!("gpu" in navigator) && !webglAvailable())) throw new Error("Graphics unavailable");
        const [sim, module] = await Promise.all([loadSim(), import("./driveStage")]);
        if (disposed || expired) return;
        if (!sim) throw new Error("Simulation unavailable");
        setStatus("Warming up the Engine");
        const mounted = await module.createDriveStage(canvas, sim, (label) => {
          if (!disposed && !expired) setStatus(label);
        });
        if (disposed || expired) return mounted.dispose();
        stage.current = mounted;
        setLoaded(true);
      } catch (error) {
        if (!disposed && !expired) {
          if (process.env.NODE_ENV === "development") console.error("Expedition renderer failed to start", error);
          setFallback("The 3D pass could not load. Retry or use the route book.");
        }
      } finally {
        window.clearTimeout(timeout);
      }
    }
    void prepare();
    return () => {
      disposed = true;
      window.clearTimeout(timeout);
      void loop.current?.stop().catch(() => undefined);
      loop.current = null;
      stage.current?.dispose();
      stage.current = null;
    };
  }, [attempt]);

  useEffect(() => {
    if (result) resultTitle.current?.focus({ preventScroll: true });
  }, [result]);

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
    void loop.current?.stop().catch(() => undefined);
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

  const finish = useCallback(
    async (runId: string, distanceMm: number) => {
      if (finishing.current) {
        return;
      }
      finishing.current = true;
      setSaving(true);
      setReady(false);
      setPaused(false);
      setStatus("Saving your run");
      clearAllControls();
      let highWaterMm = distanceMm;
      let projectedPlace: number | null = null;
      try {
        const stopped = await loop.current?.stop();
        loop.current = null;
        highWaterMm = stopped?.distanceMm ?? distanceMm;
        if (practice) {
          writeBestMm(highWaterMm);
          setResult({ runId, highWaterMm, percent: 0, projectedPlace, note: "Practice run · best distance saved on this device" });
          return;
        }
        const finished = await fetch(`/api/v1/runs/${runId}/finish`, {
          method: "POST",
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
        const finishPayload = (await finished.json().catch(() => null)) as {
          data?: { highWaterMm: number; percent: number; projectedPlace: number | null; pending: boolean };
          error?: { code?: string; message?: string };
        } | null;
        if (finishPayload?.error?.code === "SIM_VERSION_MISMATCH") {
          offerFreshRun();
          return;
        }
        if (!finished.ok || !finishPayload?.data || finishPayload.data.pending) {
          throw new Error("Run not verified");
        }
        const verified = finishPayload.data;
        highWaterMm = verified.highWaterMm;
        projectedPlace = verified.projectedPlace;
        writeBestMm(highWaterMm);
        setBestMm(readBestMm());
        let percent = 0;
        if (verified.percent > 0) {
          setStatus("Confirming your discount");
          const claim = await fetch(`/api/v1/runs/${runId}/claim`, {
            method: "POST",
            signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
          });
          const payload = (await claim.json().catch(() => null)) as {
            data?: { percent: number; highWaterMm: number };
            error?: { code?: string };
          } | null;
          if (payload?.error?.code === "SIM_VERSION_MISMATCH") {
            offerFreshRun();
            return;
          }
          if (!claim.ok || !payload?.data) throw new Error("Discount not confirmed");
          highWaterMm = payload.data.highWaterMm;
          percent = payload.data.percent;
        }
        setResult({ runId, highWaterMm, percent, projectedPlace });
      } catch {
        setResult({ runId, highWaterMm, percent: 0, projectedPlace,
          note: projectedPlace === null ? "This run could not be verified." : "Your discount could not be confirmed." });
      } finally {
        loop.current = null;
        setSaving(false);
        finishing.current = false;
      }
    },
    [offerFreshRun],
  );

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
      setLoaded(false);
      setFallback(null);
      setStatus("Surveying the route");
      setAttempt((n) => n + 1);
      return;
    }
    const fromPreview = !result && !session.current;
    starting.current = true;
    setBooting(true);
    setStatus("Entering the pass");
    setResult(null);
    setPlaying(false);
    setReady(false);
    setFallback(null);
    setPaused(false);
    pausedRef.current = false;
    clearAllControls();
    try {
      if (loop.current) {
        await loop.current.stop();
        loop.current = null;
      }
      const sim = await loadSim();
      if (!sim) {
        setFallback("The drive simulation could not load. Try again or use the route book.");
        return;
      }
      const transition = fromPreview ? mounted.enter() : null;
      const payload: { data?: RunSession; error?: { message: string } } = practice
        ? { data: { id: crypto.randomUUID(), seed: CAPE_SEED, simVersion: sim.SIM_VERSION,
            startMm: transition?.startMm ?? 0, restartGrade: null } }
        : await fetch("/api/v1/runs", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ mode: "drive", restartOf: result?.runId, startMm: transition?.startMm }),
            signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
          }).then(response => response.json());
      if (!payload.data) {
        setFallback(payload.error?.message ?? "The run could not start.");
        return;
      }
      if (stage.current !== mounted) return;
      const { runDriveLoop } = await import("./runDriveLoop");
      if (stage.current !== mounted) return;
      if (transition && !(await transition.finished)) {
        if (stage.current !== mounted) return;
        mounted.dispose();
        stage.current = null;
        setLoaded(false);
        throw new Error("The preview could not finish");
      }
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
    } catch {
      if (loop.current) {
        await loop.current.stop().catch(() => undefined);
        loop.current = null;
      }
      setPlaying(false);
      setReady(false);
      setFallback("The pass could not start. Retry or use the route book.");
    } finally {
      starting.current = false;
      setBooting(false);
    }
  }

  const showHud = playing && ready && !result;
  const showStart = !playing && !result && !booting && (loaded || fallback);
  const showCount = playing && !ready && !result && /^[123]$/.test(status);
  const hudProgressPct = timelineProgressPercent(hud.distanceMm);
  const showLoading = (!loaded && !fallback) || booting || saving;

  return (
    <div className={`expedition-stage${playing || result ? " is-playing" : ""}`}>
      <canvas key={attempt} ref={canvasRef} className="expedition-canvas" aria-label="TORQ-90 on Alpine Pass" />
      <div className={`drive-survey${showLoading ? " is-visible" : ""}${loaded ? " over-preview" : ""}`}
        role="status" aria-hidden={!showLoading}>
        <div className="drive-loading-copy">
          <span className="torq-kicker">Alpine Pass</span>
          <span key={showLoading ? status : "idle"} className="drive-loading-phase">{showLoading ? status : null}</span>
          <span className="drive-loading-line" aria-hidden="true" />
        </div>
      </div>
      {showHud ? (
        <div className="expedition-hud torq-mono">
          <div className="pass-timeline" role="group" aria-label="Discount pass progress">
            <div className="pass-timeline-head">
              <span><span className="pass-stat-label">Distance</span> {formatKm(hud.distanceMm)}</span>
              <span><span className="pass-stat-label">Best</span> {formatKm(bestMm)}</span>
            </div>
            <div className="pass-timeline-rail">
              <div className="pass-timeline-track">
                <div
                  className="pass-timeline-fill"
                  style={{ transform: `scaleX(${hudProgressPct / 100})` }}
                />
              </div>
              <div className="pass-timeline-nodes">
                {THRESHOLDS.map((tier, index) => {
                  const earned = hud.distanceMm >= tier.mm;
                  const position = ((index + 1) / THRESHOLDS.length) * 100;
                  return (
                    <div
                      key={tier.percent}
                      className={`pass-timeline-node${earned ? " is-earned" : ""}`}
                      style={{ left: `${position}%` }}
                    >
                      <span className="pass-timeline-pip" />
                      <span className="pass-timeline-label">{practice ? formatKm(tier.mm) : `${tier.percent}%`}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="expedition-telemetry">
            <Speedometer speed={hud.speed} />
          </div>

          <span className="sr-only" role="status">{!practice && hud.percent > 0 ? `${hud.percent}% off reached` : ""}</span>
        </div>
      ) : null}
      {showStart ? (
        <div className="expedition-start">
          <p className="torq-kicker">Alpine Pass</p>
          <p role={fallback ? "alert" : undefined}>{fallback ?? (practice ? "Practice drive · local scores only" : "Drive the pass to earn up to 25% off.")}</p>
          <button type="button" className="torq-btn torq-btn-solid" onClick={() => void start()}>
            {fallback ? "Retry drive" : "Drive"}
          </button>
          {fallback && !practice ? (
            <Link className="torq-btn torq-btn-solid" href="/expedition/route-book">
              Earn without driving
            </Link>
          ) : null}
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
        </div>
      ) : null}
      {paused && showHud ? (
        <div className="expedition-paused" role="status">
          <span>Paused</span>
          <small className="torq-mono">Press P or Esc to resume</small>
        </div>
      ) : null}
      {showCount ? (
        <div className="expedition-load" role="status" aria-live="polite">
          <p key={status} className="expedition-count">
            {status}
          </p>
        </div>
      ) : null}
      {result ? (
        <div className="expedition-result-backdrop">
          {result.percent > 0 && <Confetti key={result.runId} />}
          <section className="expedition-result" aria-labelledby="expedition-result-title">
            <div className="result-header">
              <span className="result-route torq-mono">Alpine Pass</span>
              <h2 id="expedition-result-title" ref={resultTitle} tabIndex={-1}>
                {result.percent > 0 ? `${result.percent}% off` : "Run ended"}
              </h2>
            </div>
            <dl className="result-metrics torq-mono">
              <div className="result-metric">
                <dt>Score</dt>
                <dd>{formatKm(result.highWaterMm)}</dd>
              </div>
              <div className="result-metric">
                <dt>{practice ? "Device best" : "Leaderboard · projected"}</dt>
                <dd>{practice ? formatKm(bestMm) : result.projectedPlace == null ? "Unranked" : `#${result.projectedPlace}`}</dd>
              </div>
            </dl>
            {result.note && <p className="expedition-result-note">{result.note}</p>}

            <div className="result-actions">
              {result.percent > 0 ? (
                <>
                  <Link className="torq-btn torq-btn-solid result-action-primary" href="/cart">
                    Apply to bag
                  </Link>
                  <button type="button" className="torq-btn" onClick={() => void start()}>
                    Drive again
                  </button>
                  <Link className="torq-btn" href="/leaderboard">
                    Leaderboard
                  </Link>
                </>
              ) : (
                <>
                  <button type="button" className="torq-btn torq-btn-solid result-action-primary" onClick={() => void start()}>
                    Drive again
                  </button>
                  <Link className="torq-btn" href="/leaderboard">
                    Leaderboard
                  </Link>
                </>
              )}
            </div>
          </section>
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
