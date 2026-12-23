"use client";

import { useEffect, useRef, type ReactNode } from "react";

/** Its content comes up when it reaches the screen. Without JavaScript, or with motion off, it is simply there. */
export function Reveal({ children, className = "", delay = 0 }: { children: ReactNode; className?: string; delay?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || el.getBoundingClientRect().top < innerHeight) return;
    el.dataset.reveal = "wait";
    const o = new IntersectionObserver(
      ([e]) => {
        if (!e?.isIntersecting) return;
        el.dataset.reveal = "in";
        o.disconnect();
      },
      { rootMargin: "0px 0px -12% 0px" }
    );
    o.observe(el);
    return () => o.disconnect();
  }, []);
  return (
    <div ref={ref} className={className} style={{ "--delay": `${delay}ms` } as React.CSSProperties}>
      {children}
    </div>
  );
}
