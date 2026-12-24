"use client";

import { useEffect, useRef, useState } from "react";
import { useT } from "@/lib/i18n";
import { useInView, useMotion } from "@/lib/motion";

const LENGTH = 10;
const STEPS = [
  { at: 0, title: "The board asks", body: "The T-Rex is hungry. Its board says: pay the machine." },
  { at: 3.55, title: "Its wallet pays", body: "We sign for it and cover the network fee." },
  { at: 5.05, title: "The machine delivers", body: "It has a board and a wallet too. It saw the money arrive." },
];

/** "Dinner", ten seconds that repeat while they are on screen. The page's motion button stops it too. */
export function DinnerFilm() {
  const video = useRef<HTMLVideoElement>(null);
  const [time, setTime] = useState(0);
  const motion = useMotion();
  const t = useT();
  const seen = useInView(video, 0.35);
  const step = time >= STEPS[2]!.at ? 2 : time >= STEPS[1]!.at ? 1 : 0;

  useEffect(() => {
    const v = video.current;
    if (!v) return;
    if (seen && motion) v.play().catch(() => undefined);
    else v.pause();
  }, [seen, motion]);

  function show(i: number) {
    const v = video.current;
    if (!v) return;
    v.currentTime = i ? STEPS[i]!.at + 0.05 : 0.6;
    setTime(v.currentTime);
  }

  return (
    <figure>
      <div className="relative overflow-hidden rounded-2xl shadow-[0_0_0_1px_rgb(255_255_255/0.12),0_30px_60px_-24px_rgb(0_0_0/0.9)]">
        <video
          ref={video}
          className="block aspect-video w-full"
          poster="/art/dinner.webp"
          muted
          loop
          playsInline
          preload="metadata"
          aria-label={t("A robot T-Rex with an empty battery walks up to a vending machine. The board on its side sends a request to its wallet, a coin flies from the wallet to the machine, and the machine drops a battery. The T-Rex eats it, its eyes light up and it roars.")}
          onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)}
        >
          <source src="/art/dinner.webm" type="video/webm" />
          <source src="/art/dinner.mp4" type="video/mp4" />
        </video>
      </div>
      <figcaption>
        <ol className="mt-5 grid gap-2 sm:grid-cols-3 sm:gap-4">
          {STEPS.map((s, i) => {
            const end = STEPS[i + 1]?.at ?? LENGTH;
            const done = Math.min(1, Math.max(0, (time - s.at) / (end - s.at)));
            return (
              <li key={s.title}>
                <button type="button" onClick={() => show(i)} aria-current={step === i ? "step" : undefined} className="film-step">
                  <span className="film-bar" style={{ transform: `scaleX(${step === i ? done : 0})` }} aria-hidden="true" />
                  <span className="display text-3xl leading-none text-amber-light sm:text-4xl" aria-hidden="true">
                    {i + 1}
                  </span>
                  <span className="min-w-0">
                    <strong className="block text-lg font-extrabold leading-tight sm:text-xl">{t(s.title)}</strong>
                    <span className="mt-1 block leading-snug text-bone-soft">{t(s.body)}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      </figcaption>
    </figure>
  );
}
