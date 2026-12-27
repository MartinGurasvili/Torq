"use client";

import { useEffect, useRef, useState } from "react";

type ConfettiParticle = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  width: number;
  height: number;
  color: string;
  rotation: number;
  rotSpeed: number;
  tilt: number;
  tiltSpeed: number;
  alpha: number;
  decay: number;
};

// Warm archival TORQ celebratory palette: brushed amber, ivory, alpine sage, forest, terracotta.
const CONFETTI_COLORS = [
  "#e9b968",
  "#f4d28b",
  "#fcf8ee",
  "#7da887",
  "#2f6f4f",
  "#c46a2d",
  "#d8cfbc",
] as const;

export function Confetti({ durationMs = 3400 }: { durationMs?: number }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [showing, setShowing] = useState(() => {
    if (typeof window === "undefined") return false;
    return !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  });

  useEffect(() => {
    if (!showing) return;

    const canvas = canvasRef.current;
    if (!canvas) return;
    const context = canvas.getContext("2d");
    if (!context) return;

    const rect = canvas.getBoundingClientRect();
    const width = rect.width || window.innerWidth;
    const height = rect.height || window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.max(1, Math.round(width * dpr));
    canvas.height = Math.max(1, Math.round(height * dpr));
    context.setTransform(dpr, 0, 0, dpr, 0, 0);

    const particleCount = Math.min(130, Math.max(64, Math.floor(width * 0.1)));
    const origins = [
      { x: width * 0.28, y: height * 0.38 },
      { x: width * 0.5, y: height * 0.3 },
      { x: width * 0.72, y: height * 0.38 },
    ];

    const particles: ConfettiParticle[] = Array.from({ length: particleCount }, (_, idx) => {
      const origin = origins[idx % origins.length]!;
      const angle = -Math.PI / 2 + (Math.random() - 0.5) * 1.45;
      const speed = 4.2 + Math.random() * 6.8;
      return {
        x: origin.x + (Math.random() - 0.5) * 36,
        y: origin.y + (Math.random() - 0.5) * 24,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 1.2,
        width: 5 + Math.random() * 5,
        height: 3 + Math.random() * 4,
        color: CONFETTI_COLORS[Math.floor(Math.random() * CONFETTI_COLORS.length)] ?? CONFETTI_COLORS[0],
        rotation: Math.random() * Math.PI * 2,
        rotSpeed: (Math.random() - 0.5) * 0.16,
        tilt: Math.random() * Math.PI * 2,
        tiltSpeed: 0.08 + Math.random() * 0.14,
        alpha: 0.92 + Math.random() * 0.08,
        decay: 0.0038 + Math.random() * 0.0035,
      };
    });

    let animationId = 0;

    function animate() {
      if (!context) return;
      context.clearRect(0, 0, width, height);
      let active = false;

      for (const p of particles) {
        if (p.alpha <= 0 || p.y > height + 24) continue;
        active = true;
        p.x += p.vx;
        p.y += p.vy;
        p.vy += 0.14;
        p.vx *= 0.985;
        p.vy *= 0.992;
        p.rotation += p.rotSpeed;
        p.tilt += p.tiltSpeed;
        p.alpha -= p.decay;

        const alpha = Math.min(1, Math.max(0, p.alpha));
        if (alpha <= 0) continue;

        const flutter = Math.max(0.22, Math.abs(Math.cos(p.tilt)));
        context.globalAlpha = alpha;
        context.fillStyle = p.color;
        context.save();
        context.translate(p.x, p.y);
        context.rotate(p.rotation);
        context.fillRect(-p.width / 2, (-p.height * flutter) / 2, p.width, p.height * flutter);
        context.restore();
      }

      if (active) {
        animationId = requestAnimationFrame(animate);
      } else {
        setShowing(false);
      }
    }

    animationId = requestAnimationFrame(animate);
    const stopTimer = window.setTimeout(() => {
      setShowing(false);
    }, durationMs);

    return () => {
      cancelAnimationFrame(animationId);
      window.clearTimeout(stopTimer);
      context.clearRect(0, 0, width, height);
    };
  }, [showing, durationMs]);

  if (!showing) return null;

  return <canvas ref={canvasRef} className="confetti-canvas" aria-hidden="true" />;
}
