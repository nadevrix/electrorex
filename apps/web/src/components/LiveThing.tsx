"use client";

import { useEffect, useState } from "react";
import { Thing } from "@/components/Thing";
import { SHEETS, THINGS, type LiveName } from "@/lib/art";

interface Props {
  name: LiveName;
  /** It moves while this is true, and rests on its still picture otherwise. */
  playing: boolean;
  /** Gets its frames ready before its turn. */
  preload?: boolean;
  alt?: string;
  width?: number;
  className?: string;
}

/** A thing that can move: a sheet of frames over its still picture, both drawn from the same place. */
export function LiveThing({ name, playing, preload = false, alt, width, className = "" }: Props) {
  const [ready, setReady] = useState(false);
  const { frames, seconds, rest } = SHEETS[name];
  const url = `/art/things/${name}-m.webp`;

  useEffect(() => {
    if (!(playing || preload) || ready) return;
    const img = new Image();
    img.src = url;
    let alive = true;
    img.decode().then(
      () => alive && setReady(true),
      () => undefined
    );
    return () => {
      alive = false;
    };
  }, [playing, preload, ready, url]);

  const [w, h] = THINGS[name];
  const moving = playing && ready;
  // Both pictures overlap for an instant at each change, or the browser may show neither.
  const [covered, setCovered] = useState(false);
  useEffect(() => {
    const id = setTimeout(() => setCovered(moving), 130);
    return () => clearTimeout(id);
  }, [moving]);

  return (
    <span className={`live ${className}`} style={{ aspectRatio: `${w} / ${h}` }}>
      <Thing name={name} alt={alt} width={width} className={`h-full w-full ${moving && covered ? "invisible" : ""}`} />
      {(moving || covered) && (
        <span
          className="sheet"
          style={
            {
              backgroundImage: `url(${url})`,
              animationPlayState: moving ? "running" : "paused",
              backgroundSize: `600% ${(frames / 6) * 100}%`,
              "--row": `${seconds / (frames / 6)}s`,
              "--all": `${seconds}s`,
              "--rows": frames / 6,
              // Starts on the frame of the still picture, so it does not jump.
              "--from": `${-rest * seconds}s`,
            } as React.CSSProperties
          }
        />
      )}
    </span>
  );
}
