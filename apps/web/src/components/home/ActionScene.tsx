"use client";

import { useEffect, useState } from "react";
import { LiveThing } from "@/components/LiveThing";
import { Thing } from "@/components/Thing";
import { isLive, type ThingName } from "@/lib/art";

export interface Scene {
  /** Who acts. A board, unless something else sets it off. */
  from?: ThingName;
  /** What goes from the left to the right. */
  moves: ThingName;
  to: ThingName;
  /** What the one on the right does about it, next to it. */
  then?: ThingName;
  /** Milliseconds until the thing on the right begins to move. */
  after?: number;
  /** What comes back, if anything. */
  back?: ThingName;
  /** The whole scene in one sentence. */
  alt: string;
}

function Part({ name, playing, preload, width, className }: { name: ThingName; playing: boolean; preload: boolean; width: number; className?: string }) {
  return isLive(name) ? (
    <LiveThing name={name} playing={playing} preload={preload} width={width} className={className} />
  ) : (
    <Thing name={name} width={width} className={className} />
  );
}

/** Who acts on the left, who gets it on the right and what moves in between. Still, it tells the same. */
export function ActionScene({ from = "esp32", moves, to, then, after = 0, back, alt, playing, preload }: Scene & { playing: boolean; preload: boolean }) {
  const [answers, setAnswers] = useState(false);
  useEffect(() => {
    setAnswers(false);
    if (!playing) return;
    const id = setTimeout(() => setAnswers(true), after);
    return () => clearTimeout(id);
  }, [playing, after]);

  return (
    <div role="img" aria-label={alt} className={`scene ${then ? "scene-paid" : ""} ${playing ? "scene-on" : ""}`}>
      <Part name={from} playing={playing} preload={preload} width={260} className="scene-from" />
      <svg viewBox="0 0 100 40" className="scene-way" aria-hidden="true">
        <path d="M3 34C22 8 68 6 93 25" />
        <path d="M85 24.500 93.500 25.400 90.400 17.400" />
      </svg>
      <div className="scene-to">
        <Part name={to} playing={answers} preload={preload} width={240} className="scene-to-thing" />
      </div>
      {then && <Part name={then} playing={playing} preload={preload} width={200} className="scene-then" />}
      <Thing name={moves} width={130} className="scene-moves" />
      {back && <Thing name={back} width={120} className="scene-back" />}
    </div>
  );
}
