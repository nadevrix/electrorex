"use client";

import { useRef, type ReactNode } from "react";
import { useInView, useLoop, useMotion } from "@/lib/motion";
import { Ferns } from "@/components/home/Ferns";
import { Mosquito } from "@/components/home/Mosquito";
import { RexLive } from "@/components/home/RexLive";
import { Sparks } from "@/components/home/Sparks";

/** The forest at the top of the home page. The T-Rex follows the mosquito of the pointer; the plants only answer to its roar. */
export function HeroScene({ header, children }: { header: ReactNode; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const wanted = useRef<[number, number]>([0, 0]);
  const look = useRef<[number, number]>([0, 0]);
  const motion = useMotion();
  const seen = useInView(box, 0);

  useLoop(motion && seen, (_, dt) => {
    const k = Math.min(1, dt * 3.2);
    look.current[0] += (wanted.current[0] - look.current[0]) * k;
    look.current[1] += (wanted.current[1] - look.current[1]) * k;
    box.current?.style.setProperty("--mx", look.current[0].toFixed(4));
    box.current?.style.setProperty("--my", look.current[1].toFixed(4));
  });

  return (
    <div
      ref={box}
      className="relative isolate overflow-hidden text-bone"
      onPointerMove={(e) => {
        if (e.pointerType !== "mouse") return;
        const r = e.currentTarget.getBoundingClientRect();
        wanted.current = [((e.clientX - r.left) / r.width) * 2 - 1, ((e.clientY - r.top) / r.height) * 2 - 1];
      }}
      onPointerLeave={() => (wanted.current = [0, 0])}
    >
      <div className="absolute inset-0 -z-10">
        <div className="near h-full w-full" style={{ "--near": "-9px" } as React.CSSProperties}>
          <img src="/art/forest.webp" alt="" fetchPriority="high" className="forest-breath h-full w-full object-cover object-[68%_50%]" />
        </div>
        <div className="fog bottom-[24%] h-[46%] opacity-55" />
        <div className="absolute inset-0 bg-[linear-gradient(90deg,rgb(8_13_10/0.86),rgb(8_13_10/0.45)_46%,transparent_72%),linear-gradient(0deg,#0b110d,transparent_30%),linear-gradient(180deg,rgb(8_13_10/0.7),transparent_16%)]" />
        <div className="absolute inset-0 bg-[#080d0a]/55 lg:hidden" />
      </div>

      {header}

      <main className="mx-auto grid max-w-7xl px-4 sm:px-8 lg:min-h-[min(46rem,calc(100dvh-6rem))] lg:grid-cols-[minmax(0,1.02fr)_minmax(0,1fr)] lg:items-center">
        <div className="relative z-10 pt-8 sm:pt-14 lg:pb-28 lg:pt-0">{children}</div>
        <div className="relative -mr-4 mt-2 h-[19rem] sm:-mr-8 sm:h-[27rem] lg:mr-0 lg:h-full lg:self-stretch">
          <RexLive
            look={look}
            className="rex-comes absolute -bottom-6 right-[-16%] w-[112%] sm:right-[-6%] sm:w-[88%] lg:-right-36 lg:bottom-[-3.5rem] lg:w-[128%] xl:-right-44"
          />
        </div>
      </main>

      <div className="fog fog-near -bottom-10 h-56 opacity-60" />
      <Sparks kind="fireflies" className="absolute inset-0" />
      <Ferns />
      <Mosquito />
    </div>
  );
}
