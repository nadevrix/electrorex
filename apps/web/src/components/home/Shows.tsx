"use client";

import { useRef } from "react";
import { ActionScene, type Scene } from "@/components/home/ActionScene";
import { LiveThing } from "@/components/LiveThing";
import { useT } from "@/lib/i18n";
import { useInView, useMotion, useTurns } from "@/lib/motion";
import type { LiveName } from "@/lib/art";

/** Rows of things that move one at a time, or when they are pointed at, so the eye always knows where to go. */
const ROUND = 3.05;

const ACTIONS: ReadonlyArray<Scene & { title: string; body: string }> = [
  { moves: "coin", to: "raspberry", alt: "A board sends a coin to another board", title: "Pay", body: "Stock is low? It pays the supplier, in ETH, USDC or any token." },
  { from: "wallet", moves: "coin", to: "esp32", then: "barrier", alt: "Another wallet sends a coin to a board, and the barrier next to the board opens", title: "Get paid", body: "The money arrives and the gate opens, or the machine delivers." },
  { moves: "coin", to: "shop", back: "battery", alt: "A board sends a coin to a vending machine and gets a battery", title: "Buy and sell", body: "In the shops and markets already on Arbitrum." },
  { moves: "ticket", to: "dino", after: 1000, alt: "A board sends ticket number 42 to a robot dinosaur", title: "Hand out NFTs", body: "Someone won, or showed up: the ticket goes to their wallet." },
  { from: "coinbox", moves: "coin", to: "blocks", alt: "A real coin drops into a slot and a payment leaves for Arbitrum", title: "Use any contract", body: "A sensor changes, and it calls your app's contract." },
  { moves: "letter", to: "padlock", after: 950, alt: "A board sends a signed letter and a padlock opens", title: "Sign", body: "Proof that the message came from this board." },
];

export function Actions() {
  const box = useRef<HTMLUListElement>(null);
  const seen = useInView(box, 0.15);
  const motion = useMotion();
  const [turn, take] = useTurns(box, ROUND, motion && seen);
  const t = useT();
  return (
    <ul ref={box} className="mt-10 grid gap-x-7 gap-y-11 sm:grid-cols-2 lg:grid-cols-3">
      {ACTIONS.map(({ title, body, alt, ...scene }, i) => (
        <li key={title} onPointerEnter={() => take(i)}>
          <ActionScene {...scene} alt={t(alt)} playing={turn === i} preload={motion && seen} />
          <h3 className="mt-4 text-2xl font-extrabold">{t(title)}</h3>
          <p className="mt-1 text-lg leading-snug text-ink-soft">{t(body)}</p>
        </li>
      ))}
    </ul>
  );
}

const LIMITS: ReadonlyArray<[LiveName, string, string]> = [
  ["meter", "A daily limit", "You choose how much ETH it can spend in 24 hours."],
  ["padlock", "Only what you allow", "Any contract, or only the ones you approve."],
  ["power", "One switch to stop it", "Pause a board and its wallet stops signing."],
  ["key", "A secret you can replace", "If someone copies it, change it. The money does not move."],
];

export function Limits() {
  const box = useRef<HTMLUListElement>(null);
  const seen = useInView(box, 0.25);
  const motion = useMotion();
  const [turn, take] = useTurns(box, ROUND, motion && seen);
  const t = useT();
  return (
    <ul ref={box} className="mt-10 grid gap-x-6 gap-y-10 sm:grid-cols-2 lg:grid-cols-4">
      {LIMITS.map(([thing, title, body], i) => (
        <li key={title} onPointerEnter={() => take(i)}>
          <div className={`plinth h-48 ${turn === i ? "plinth-lit" : ""}`}>
            <LiveThing name={thing} playing={turn === i} preload={motion && seen} width={220} className="h-36" />
          </div>
          <h3 className="mt-4 text-xl font-extrabold leading-tight text-bone">{t(title)}</h3>
          <p className="mt-1.5 leading-relaxed text-bone-soft">{t(body)}</p>
        </li>
      ))}
    </ul>
  );
}

const IDEAS: ReadonlyArray<[LiveName, string, string]> = [
  ["dino", "A tokenized dinosaur", "that carries its own NFT and signs to prove it is the original"],
  ["coinbox", "A coin machine", "that takes real coins and hands out tokens"],
  ["charger", "A charger", "that gets paid for every kilowatt"],
  ["sensor", "A weather station", "that sells its readings"],
];

export function Ideas() {
  const box = useRef<HTMLUListElement>(null);
  const seen = useInView(box, 0.2);
  const motion = useMotion();
  const [turn, take] = useTurns(box, ROUND, motion && seen);
  const t = useT();
  return (
    <ul ref={box} className="mt-10 grid grid-cols-2 gap-x-5 gap-y-10 lg:grid-cols-4">
      {IDEAS.map(([thing, who, what], i) => (
        <li key={who} onPointerEnter={() => take(i)} className="text-center">
          <div className="flex h-36 items-end justify-center sm:h-56">
            <LiveThing
              name={thing}
              playing={turn === i}
              preload={motion && seen}
              width={300}
              className={thing === "dino" ? "w-full max-w-[19rem]" : "h-full"}
            />
          </div>
          <p className="mt-4 text-lg leading-snug text-ink-soft">
            <strong className="block text-xl font-extrabold leading-tight text-ink">{t(who)}</strong> {t(what)}
          </p>
        </li>
      ))}
    </ul>
  );
}
