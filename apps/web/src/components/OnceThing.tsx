"use client";

import { useEffect, useRef, useState } from "react";
import { LiveThing } from "@/components/LiveThing";
import { Thing } from "@/components/Thing";
import { SHEETS, isLive, type ThingName } from "@/lib/art";
import { useInView, useMotion } from "@/lib/motion";

/** In the dashboard things move once when they appear, and again under the pointer. Never in a loop. */
export function OnceThing({ name, width, className = "" }: { name: ThingName; width?: number; className?: string }) {
  const box = useRef<HTMLSpanElement>(null);
  const seen = useInView(box, 0.6);
  const motion = useMotion();
  const [playing, setPlaying] = useState(false);
  const live = isLive(name);

  useEffect(() => {
    if (live && seen && motion) setPlaying(true);
  }, [live, seen, motion]);
  useEffect(() => {
    if (!playing || !isLive(name)) return;
    const id = setTimeout(() => setPlaying(false), SHEETS[name].seconds * 1000);
    return () => clearTimeout(id);
  }, [playing, name]);

  return (
    <span ref={box} onPointerEnter={() => motion && setPlaying(true)} className={`inline-flex items-center justify-center ${className}`}>
      {live ? (
        <LiveThing name={name} playing={playing} preload={seen && motion} width={width} className="max-h-full max-w-full" />
      ) : (
        <Thing name={name} width={width} className="max-h-full max-w-full" />
      )}
    </span>
  );
}
