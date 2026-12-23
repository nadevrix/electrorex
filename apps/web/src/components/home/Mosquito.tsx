"use client";

import { useEffect, useRef } from "react";
import { ROAR } from "@/components/home/RexLive";
import { useLoop, useMotion } from "@/lib/motion";

/**
 * A mosquito in the place of the pointer, for the T-Rex to follow. The tip of its needle is the exact point. Over a
 * button or a link the normal pointer comes back. tools/art/mosquito.js makes its picture.
 */
export function Mosquito() {
  const body = useRef<HTMLDivElement>(null);
  const motion = useMotion();
  const fly = useRef({ x: 0, y: 0, fromX: 0, fromY: 0, on: false, side: 1, face: 1, tilt: 0, still: 0, clock: 0, blown: -99, force: 0 });

  useEffect(() => {
    const cover = body.current?.parentElement;
    if (!motion || !cover) return;
    const f = fly.current;
    const show = (on: boolean) => {
      f.on = on;
      cover.toggleAttribute("data-mosquito", on);
    };
    const move = (e: PointerEvent) => {
      if (!f.on) [f.fromX, f.fromY] = [e.clientX, e.clientY];
      [f.x, f.y] = [e.clientX, e.clientY];
      show(e.pointerType === "mouse" && !(e.target as Element).closest("a, button"));
    };
    const leave = () => show(false);
    const roar = (e: Event) => ([f.blown, f.force] = [f.clock, (e as CustomEvent<number>).detail]);
    cover.addEventListener("pointermove", move);
    cover.addEventListener("pointerleave", leave);
    addEventListener(ROAR, roar);
    return () => {
      cover.removeEventListener("pointermove", move);
      cover.removeEventListener("pointerleave", leave);
      removeEventListener(ROAR, roar);
      leave();
    };
  }, [motion]);

  useLoop(motion, (t, dt) => {
    const f = fly.current;
    f.clock = t;
    if (!f.on || !body.current || !dt) return;
    const vx = (f.x - f.fromX) / dt, vy = (f.y - f.fromY) / dt;
    [f.fromX, f.fromY] = [f.x, f.y];
    const soft = (speed: number) => 1 - Math.exp(-dt * speed);
    if (Math.abs(vx) > 60) f.side = vx > 0 ? -1 : 1;
    f.face += (f.side - f.face) * soft(16);
    f.tilt += (Math.max(-16, Math.min(16, vy * 0.012 - Math.abs(vx) * 0.008)) - f.tilt) * soft(9);
    f.still += ((Math.hypot(vx, vy) < 20 ? 1 : 0) - f.still) * soft(4);
    // The breath reaches it, throws it back, and it returns to its place.
    const k = t - f.blown - 0.3;
    const gust = k > 0 ? Math.min(1, k / 0.16) * Math.exp(-Math.max(0, k - 0.5) * 4.5) * f.force : 0;
    const x = f.x + Math.sin(t * 2.3) * 3 * f.still - gust * (70 + 9 * Math.sin(t * 41));
    const y = f.y + Math.sin(t * 3.7) * 4 * f.still - gust * (26 + 8 * Math.sin(t * 53));
    body.current.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) rotate(${(f.tilt * f.face + gust * 24).toFixed(1)}deg) scaleX(${f.face.toFixed(3)})`;
  });

  return <div ref={body} aria-hidden="true" className="mosquito" />;
}
