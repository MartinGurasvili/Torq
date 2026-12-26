"use client";

import { useEffect, useRef, useState } from "react";

export function Confetti() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [showing, setShowing] = useState(false);

  useEffect(() => {
    if (showing) {
      startConfetti();
    } else {
      stopConfetti();
    }
  }, [showing]);

  function startConfetti() {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    // Resize canvas
    const rect = canvas.getBoundingClientRect();
    canvas.width = rect.width * window.devicePixelRatio;
    canvas.height = rect.height * window.devicePixelRatio;
    ctx.scale(window.devicePixelRatio, window.devicePixelRatio);
    canvas.style.width = rect.width + "px";
    canvas.style.height = rect.height + "px";

    // Colors - green gradient
    const colors = [
      "#7eff98",
      "#75f892",
      "#6ef68d",
      "#6df487",
      "#64f282",
      "#5bf07d",
      "#58ee79",
      "#4eeb74",
      "#45e96f",
      "#3edc6a",
      "#36d264",
      "#2dd05f",
    ];

    const particles = [];
    const particleCount = Math.floor(rect.width * 0.15); // ~15% of screen area

    for (let i = 0; i < particleCount; i++) {
      particles.push({
        x: Math.random() * rect.width,
        y: Math.random() * rect.height,
        vx: (Math.random() - 0.5) * 1.5,
        vy: Math.random() * 1.2 + 0.5,
        size: Math.random() * 4 + 2,
        color: colors[Math.floor(Math.random() * colors.length)],
        rotation: Math.random() * Math.PI * 2,
        rotSpeed: (Math.random() - 0.5) * 0.1,
        alpha: Math.random() * 0.8 + 0.2,
        decay: Math.random() * 0.01 + 0.002,
        twinkle: Math.random() * Math.PI * 2,
      });
    }

    let animationId: number;

    function animate() {
      ctx.clearRect(0, 0, rect.width, rect.height);
      let active = false;

      for (const p of particles) {
        active = true;
        p.x += p.vx;
        p.y += p.vy;
        p.vy += 0.015; // gravity
        p.vx *= 0.995; // air resistance
        p.rotation += p.rotSpeed;
        p.alpha -= p.decay;
        p.twinkle += 0.1;
        const twinkle = Math.sin(p.twinkle) * 0.02;

        ctx.globalAlpha = Math.max(0, p.alpha) + twinkle;
        ctx.fillStyle = p.color;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rotation);
        ctx.beginPath();
        ctx.rect(-p.size / 2, -p.size / 2, p.size, p.size);
        ctx.fill();
        ctx.restore();
      }

      if (active) {
        animationId = requestAnimationFrame(animate);
      } else {
        cancelAnimationFrame(animationId);
      }
    }

    animationId = requestAnimationFrame(animate);

    // Auto stop after 2.5 seconds
    setTimeout(() => {
      setShowing(false);
    }, 2500);
  }

  function stopConfetti() {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.clearRect(0, 0, canvas.width, canvas.height);

    const particles = [];
    const rect = canvas.getBoundingClientRect();
    const particleCount = Math.floor(rect.width * 0.15);

    for (let i = 0; i < particleCount; i++) {
      particles.push({
        x: Math.random() * rect.width,
        y: Math.random() * rect.height,
        vx: (Math.random() - 0.5) * 1.5,
        vy: Math.random() * 1.2 + 0.5,
        size: Math.random() * 4 + 2,
        color: [
          "#7eff98",
          "#75f892",
          "#6ef68d",
          "#6df487",
          "#64f282",
          "#5bf07d",
          "#58ee79",
          "#4eeb74",
          "#45e96f",
          "#3edc6a",
          "#36d264",
          "#2dd05f",
        ][Math.floor(Math.random() * 12)],
        rotation: Math.random() * Math.PI * 2,
        rotSpeed: (Math.random() - 0.5) * 0.1,
        alpha: Math.random() * 0.8 + 0.2,
        decay: Math.random() * 0.01 + 0.002,
        twinkle: Math.random() * Math.PI * 2,
      });
    }

    let animationId;

    function animate() {
      ctx.clearRect(0, 0, rect.width, rect.height);
      let active = false;

      for (const p of particles) {
        active = true;
        p.x += p.vx;
        p.y += p.vy;
        p.vy += 0.015;
        p.vx *= 0.995;
        p.rotation += p.rotSpeed;
        p.alpha -= p.decay;
        p.twinkle += 0.1;
        const twinkle = Math.sin(p.twinkle) * 0.02;

        ctx.globalAlpha = Math.max(0, p.alpha) + twinkle;
        ctx.fillStyle = p.color;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rotation);
        ctx.beginPath();
        ctx.rect(-p.size / 2, -p.size / 2, p.size, p.size);
        ctx.fill();
        ctx.restore();
      }

      if (active) {
        animationId = requestAnimationFrame(animate);
      } else {
        cancelAnimationFrame(animationId);
      }
    }

    animationId = requestAnimationFrame(animate);

    setTimeout(() => {
      cancelAnimationFrame(animationId);
      ctx.clearRect(0, 0, rect.width, rect.height);
    }, 2500);
  }

  if (!showing) return null;

  return (
    <canvas
      ref={canvasRef}
      className="confetti-canvas"
      style={{
        position: "fixed",
        top: 0,
        left: 0,
        width: "100vw",
        height: "100vh",
        pointerEvents: "none",
        zIndex: 100,
        overflow: "hidden",
      }}
    />
  );
}
