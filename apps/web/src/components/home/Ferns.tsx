"use client";

import { useEffect, useRef } from "react";
import { ROAR } from "@/components/home/RexLive";
import { useInView, useLoop, useMotion } from "@/lib/motion";

/** The plants in front of the T-Rex, turning on the point where they come out of the ground, and the seconds its air takes to reach them. */
const PLANTS = [
  { src: "fern-a", className: "origin-[61%_76%] -bottom-20 right-[22%] hidden w-[25rem] lg:block", delay: 0.1 },
  { src: "fern-b", className: "origin-[57%_83%] -bottom-10 -right-14 w-[19rem] sm:w-[30rem]", delay: 0.25 },
  { src: "fern-b", className: "origin-[50%_83%] -bottom-20 -left-32 hidden w-[27rem] -scale-x-100 brightness-50 lg:block", delay: 0.9 },
] as const;

const ease = (x: number) => {
  const k = Math.min(1, Math.max(0, x));
  return k * k * (3 - 2 * k);
};

/** They sway from side to side, as in a light wind. The roar is a stronger gust that dies away little by little. */
export function Ferns() {
  const box = useRef<HTMLDivElement>(null);
  const motion = useMotion();
  const seen = useInView(box, 0);
  const clock = useRef(0);
  const roar = useRef({ at: -99, size: 0 });

  useEffect(() => {
    const push = (e: Event) => (roar.current = { at: clock.current, size: (e as CustomEvent<number>).detail });
    addEventListener(ROAR, push);
    return () => removeEventListener(ROAR, push);
  }, []);

  useLoop(motion && seen, (t) => {
    clock.current = t;
    PLANTS.forEach(({ delay }, i) => {
      const k = t - roar.current.at - delay;
      const gust = ease(k / 0.7) * Math.exp(-Math.max(0, k - 0.9) * 0.75) * roar.current.size;
      const angle = 0.7 * Math.sin(t * 1.1 + i * 1.7) - gust * (1.2 + 2.6 * Math.sin(k * 3.6));
      (box.current?.children[i] as HTMLElement).style.rotate = `${angle.toFixed(3)}deg`;
    });
  });

  return (
    <div ref={box} className="pointer-events-none absolute inset-0">
      {PLANTS.map(({ src, className }, i) => (
        <img key={i} src={`/art/${src}.webp`} alt="" className={`absolute will-change-[rotate] ${className}`} />
      ))}
    </div>
  );
}
