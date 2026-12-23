"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type RefObject } from "react";
import { MOTION_KEY } from "@/lib/motion-script";

/**
 * Whether things may move. It starts as the person asked in their system, they can change it with the
 * button on the home page, and it is remembered. CSS reads it from <html data-motion>.
 */
const listeners = new Set<() => void>();

const read = () => document.documentElement.dataset.motion !== "off";
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};

export function useMotion(): boolean {
  return useSyncExternalStore(subscribe, read, () => false);
}

export function setMotion(on: boolean) {
  document.documentElement.dataset.motion = on ? "on" : "off";
  try {
    localStorage.setItem(MOTION_KEY, on ? "on" : "off");
  } catch {
    // Private window: it lasts until the page is closed.
  }
  listeners.forEach((fn) => fn());
}

/** True while the element is on screen. */
export function useInView(ref: RefObject<Element | null>, threshold = 0.3): boolean {
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    if (!ref.current) return;
    const o = new IntersectionObserver(([e]) => setSeen(Boolean(e?.isIntersecting)), { threshold });
    o.observe(ref.current);
    return () => o.disconnect();
  }, [ref, threshold]);
  return seen;
}

/** Calls draw on every frame, with seconds since it started and since the last one, only while active. */
export function useLoop(active: boolean, draw: (t: number, dt: number) => void) {
  const latest = useRef(draw);
  latest.current = draw;
  const clock = useRef(0);
  useEffect(() => {
    if (!active) return;
    let id = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      clock.current += dt;
      latest.current(clock.current, dt);
      id = requestAnimationFrame(tick);
    };
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
  }, [active]);
}

/**
 * Gives the turn to one child of a list after another, so that only one moves at a time. The ones that are
 * off screen are skipped. Returns whose turn it is (-1: nobody's) and a way to take it.
 */
export function useTurns(list: RefObject<HTMLElement | null>, seconds: number, active: boolean): [number, (i: number) => void] {
  const [turn, setTurn] = useState(-1);
  const seen = useRef(new Set<number>());

  useEffect(() => {
    if (!active || !list.current) {
      setTurn(-1);
      return;
    }
    const children = [...list.current.children];
    const visible = seen.current;
    const o = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          const i = children.indexOf(e.target);
          if (e.isIntersecting) visible.add(i);
          else visible.delete(i);
        }
        setTurn((t) => (visible.has(t) || !visible.size ? t : Math.min(...visible)));
      },
      { threshold: 0.55 }
    );
    children.forEach((c) => o.observe(c));
    return () => {
      o.disconnect();
      visible.clear();
    };
  }, [list, active]);

  useEffect(() => {
    if (turn < 0) return;
    const id = setTimeout(() => {
      const order = [...seen.current].sort((a, b) => a - b);
      // The same one again is a new round, so it is told apart by a pause in between.
      setTurn(order.find((i) => i > turn) ?? (order[0] === turn ? -1 : (order[0] ?? -1)));
    }, seconds * 1000);
    return () => clearTimeout(id);
  }, [turn, seconds]);

  // Alone on the screen, it rests for a moment and goes again.
  useEffect(() => {
    if (turn >= 0 || !active) return;
    const id = setTimeout(() => seen.current.size && setTurn(Math.min(...seen.current)), 1400);
    return () => clearTimeout(id);
  }, [turn, active]);

  return [turn, useCallback((i: number) => setTurn(i), [])];
}
