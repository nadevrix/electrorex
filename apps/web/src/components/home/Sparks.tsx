"use client";

import { useEffect, useRef } from "react";
import { useInView, useLoop, useMotion } from "@/lib/motion";
import { ROAR } from "@/components/home/RexLive";

interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  phase: number;
  speed: number;
}

/** Points of light over a scene: fireflies that wander, or embers that rise. The roar pushes them away. */
export function Sparks({ kind, className = "" }: { kind: "fireflies" | "embers"; className?: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const sparks = useRef<Spark[]>([]);
  const glow = useRef<HTMLCanvasElement | null>(null);
  const motion = useMotion();
  const seen = useInView(canvas, 0);

  useEffect(() => {
    if (kind !== "fireflies") return;
    const push = (e: Event) => {
      const size = (e as CustomEvent<number>).detail;
      const c = canvas.current;
      if (!c) return;
      for (const s of sparks.current) {
        const dx = s.x - c.clientWidth * 0.62;
        const dy = s.y - c.clientHeight * 0.55;
        const d = Math.hypot(dx, dy) + 1;
        const f = (size * 620 * Math.exp(-d / 420)) / d;
        s.vx += dx * f;
        s.vy += dy * f;
      }
    };
    addEventListener(ROAR, push);
    return () => removeEventListener(ROAR, push);
  }, [kind]);

  useLoop(motion && seen, (t, dt) => {
    const c = canvas.current;
    const g = c?.getContext("2d");
    if (!c || !g) return;
    const k = Math.min(devicePixelRatio, 1.5);
    const w = c.clientWidth;
    const h = c.clientHeight;
    if (c.width !== Math.round(w * k) || c.height !== Math.round(h * k)) {
      c.width = Math.round(w * k);
      c.height = Math.round(h * k);
    }
    const rising = kind === "embers";
    const wanted = Math.min(rising ? 46 : 38, Math.round((w * h) / 21000));
    while (sparks.current.length < wanted)
      sparks.current.push({ x: Math.random() * w, y: Math.random() * h, vx: 0, vy: 0, size: 3 + Math.random() ** 3 * 13, phase: Math.random() * 7, speed: 0.6 + Math.random() });
    sparks.current.length = wanted;
    if (!glow.current) {
      glow.current = document.createElement("canvas");
      glow.current.width = glow.current.height = 64;
      const x = glow.current.getContext("2d")!;
      const r = x.createRadialGradient(32, 32, 0, 32, 32, 32);
      r.addColorStop(0, "rgba(255,244,205,1)");
      r.addColorStop(0.22, rising ? "rgba(255,170,60,.75)" : "rgba(255,212,110,.7)");
      r.addColorStop(1, "rgba(255,150,30,0)");
      x.fillStyle = r;
      x.fillRect(0, 0, 64, 64);
    }
    g.setTransform(k, 0, 0, k, 0, 0);
    g.clearRect(0, 0, w, h);
    g.globalCompositeOperation = "lighter";
    for (const s of sparks.current) {
      s.vx *= 1 - 1.6 * dt;
      s.vy *= 1 - 1.6 * dt;
      s.x += (s.vx + Math.sin(t * 0.6 * s.speed + s.phase) * 13) * dt;
      s.y += (s.vy + (rising ? -20 * s.speed : Math.cos(t * 0.5 * s.speed + s.phase * 2) * 11)) * dt;
      if (s.y < -20) s.y = h + 15;
      if (s.y > h + 20) s.y = -15;
      if (s.x < -20) s.x = w + 15;
      if (s.x > w + 20) s.x = -15;
      const fade = rising ? Math.min(1, s.y / (h * 0.45)) : 1;
      g.globalAlpha = Math.max(0, (0.5 + 0.5 * Math.sin(t * 1.3 * s.speed + s.phase * 3)) * 0.9 * fade);
      g.drawImage(glow.current, s.x - s.size, s.y - s.size, s.size * 2, s.size * 2);
    }
  });

  return <canvas ref={canvas} aria-hidden="true" className={`pointer-events-none h-full w-full ${motion ? "" : "hidden"} ${className}`} />;
}
