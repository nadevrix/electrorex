"use client";

import { useEffect, useRef, useState } from "react";
import { LiveThing } from "@/components/LiveThing";
import { useInView, useMotion } from "@/lib/motion";

/** The T-Rex goes home along the bottom of the page, at the pace of its own steps. */
export function WalkingRex() {
  const box = useRef<HTMLDivElement>(null);
  const seen = useInView(box, 0);
  const motion = useMotion();
  const [seconds, setSeconds] = useState(30);

  useEffect(() => {
    if (!box.current) return;
    const o = new ResizeObserver(([e]) => {
      const rex = e!.target.firstElementChild as HTMLElement;
      // One round of the sheet is two steps, a fifth of its length.
      if (rex) setSeconds((e!.contentRect.width + rex.offsetWidth) / (rex.offsetWidth * 0.2));
    });
    o.observe(box.current);
    return () => o.disconnect();
  }, []);

  return (
    <div ref={box} aria-hidden="true" className="pointer-events-none relative z-10 -mb-3 h-28 overflow-hidden sm:h-36">
      <div className={`walks absolute bottom-0 w-44 sm:w-60 ${seen ? "" : "walks-rest"}`} style={{ animationDuration: `${seconds}s` }}>
        <LiveThing name="dino" playing={motion && seen} width={240} className="block w-full" />
      </div>
    </div>
  );
}
