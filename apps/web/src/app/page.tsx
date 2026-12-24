"use client";

import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { DinnerFilm } from "@/components/home/DinnerFilm";
import { HeroScene } from "@/components/home/HeroScene";
import { Actions, Ideas, Limits } from "@/components/home/Shows";
import { Sparks } from "@/components/home/Sparks";
import { TwoBoards } from "@/components/home/TwoBoards";
import { WalkingRex } from "@/components/home/WalkingRex";
import { MotionToggle } from "@/components/MotionToggle";
import { NetworkSwitch } from "@/components/NetworkSwitch";
import { Reveal } from "@/components/Reveal";
import { SiteHeader } from "@/components/SiteHeader";
import { T, useT } from "@/lib/i18n";

const wait = (ms: number) => ({ "--delay": `${ms}ms` }) as React.CSSProperties;
const TITLE = "text-[clamp(1.9rem,4.4vw,3.2rem)]";
const INNER = "mx-auto max-w-6xl px-4 pb-28 pt-14 sm:px-8 sm:pt-20";

export default function HomePage() {
  const t = useT();
  return (
    <div className="overflow-x-clip bg-night">
      {/* ---------------------------------------------------------------- Surface */}
      <HeroScene header={<SiteHeader />}>
        <h1 className="display bone glint enter text-[clamp(2.35rem,5.6vw,4.6rem)]" style={wait(80)}>
          <T values={{ br: <br className="hidden sm:block" /> }}>{"Give your board {br}a wallet"}</T>
        </h1>
        <p className="enter mt-6 max-w-[34rem] text-lg leading-relaxed text-bone sm:text-xl" style={wait(260)}>
          {t("Your microcontroller can pay, get paid and buy things on its own. We keep its key safe and cover the Arbitrum fees. Rex, our AI, writes the code for you.")}
        </p>
        <div className="enter mt-8 flex flex-wrap gap-4" style={wait(420)}>
          <Link href="/register" className="btn btn-amber btn-shine px-6 text-base">
            {t("Create a wallet")} <ArrowRight className="h-5 w-5" aria-hidden="true" />
          </Link>
          <Link href="/sdk" className="btn btn-slate px-6 text-base">
            {t("See the code")}
          </Link>
        </div>
        <div className="enter mt-7 flex max-w-xl flex-wrap items-center gap-x-4 gap-y-3" style={wait(560)}>
          <NetworkSwitch />
          <p className="min-w-0 flex-[1_1_15rem] text-[0.95rem] text-bone-soft">
            {t("Live on Arbitrum Sepolia, with free test money. Arbitrum One is next.")}
          </p>
        </div>
        <p className="enter mt-4 max-w-md text-[0.95rem] text-bone-soft" style={wait(640)}>
          {t("For ESP32, ESP8266, Arduino, Raspberry Pi and any other device.")}
        </p>
      </HeroScene>

      {/* ---------------------------------------------------------------- First layer: how it works */}
      <section id="how" className="layer strata scroll-mt-4">
        <div className={INNER}>
          <Reveal>
            <h2 className={`display bone glint text-center ${TITLE}`}>{t("The board asks. We do the rest.")}</h2>
          </Reveal>
          <Reveal className="mt-8 sm:mt-10">
            <DinnerFilm />
          </Reveal>

          <Reveal className="mt-16 sm:mt-24">
            <h3 className="text-2xl font-extrabold text-bone sm:text-3xl">{t("Two boards, one line each")}</h3>
            <p className="mt-3 max-w-2xl text-lg leading-relaxed text-bone-soft">
              <T values={{ q: <span className="text-amber-light" /> }}>
                {"Neither of them holds a key. And if something is wrong, the board is told why before anything is sent: <q>“Not enough ETH: the wallet has 0.001 and this needs 0.002.”</q>"}
              </T>
            </p>
          </Reveal>
          <TwoBoards />
        </div>
      </section>

      {/* ---------------------------------------------------------------- Second layer: what it can do */}
      <section className="layer slab on-stone">
        <div className={INNER}>
          <Reveal>
            <h2 className={`display carved ${TITLE}`}>{t("What your board can do on its own")}</h2>
          </Reveal>
          <Actions />
          <p className="mt-12">
            <Link href="/sdk" className="btn btn-stone px-6 text-base">
              {t("See the line of code for each one")} <ArrowRight className="h-5 w-5" aria-hidden="true" />
            </Link>
          </p>
        </div>
      </section>

      {/* ---------------------------------------------------------------- Third layer: control */}
      <section className="layer slate">
        <div className={INNER}>
          <Reveal>
            <h2 className={`display bone glint ${TITLE}`}>{t("You set the limits")}</h2>
          </Reveal>
          <Limits />
        </div>
      </section>

      {/* ---------------------------------------------------------------- Fourth layer: ideas */}
      <section className="layer slab on-stone">
        <div className={INNER}>
          <Reveal>
            <h2 className={`display carved ${TITLE}`}>{t("What will you build with it?")}</h2>
            <p className="mt-4 max-w-2xl text-lg leading-relaxed text-ink-soft">
              {t("The app and the contract are yours. The wallet belongs to your board. Here are a few ideas:")}
            </p>
          </Reveal>
          <Ideas />
        </div>
      </section>

      {/* ---------------------------------------------------------------- The bottom: amber */}
      <section className="layer relative bg-[#100a05] text-bone">
        <Sparks kind="embers" className="absolute inset-0" />
        <div className="relative mx-auto max-w-7xl px-4 pt-12 sm:px-8 sm:pt-16">
          <div className="grid items-center gap-6 lg:grid-cols-[1.15fr_1fr]">
            <div className="relative mx-auto w-full max-w-[40rem]">
              <div className="amber-breath absolute inset-[-18%] bg-[radial-gradient(closest-side,rgb(240_130_20/0.5),transparent)]" aria-hidden="true" />
              <div className="floats relative">
                <img src="/art/amber-key.webp" alt={t("A wallet key kept inside a drop of amber")} width={1000} height={833} loading="lazy" className="w-full" />
              </div>
            </div>
            <Reveal className="relative">
              <h2 className={`display bone glint ${TITLE}`}>{t("We keep the key safe")}</h2>
              <p className="mt-5 max-w-lg text-lg leading-relaxed text-bone">
                {t("Amber has kept creatures intact for millions of years. Here it keeps the wallet's key: encrypted, with us, never on the board. If you lose the board, pause it and take your money out.")}
              </p>
              <Link href="/register" className="btn btn-amber btn-shine mt-8 px-6 text-base">
                {t("Create a wallet")} <ArrowRight className="h-5 w-5" aria-hidden="true" />
              </Link>
            </Reveal>
          </div>
        </div>
        <WalkingRex />
        <footer className="layer strata text-[0.95rem] text-bone-soft">
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-x-8 gap-y-4 px-4 pb-20 pt-7 sm:px-8">
            <p>{t("Live on Arbitrum Sepolia, a test network. Arbitrum One, with real money, is coming soon.")}</p>
            <nav aria-label={t("Footer")} className="flex flex-wrap gap-x-6 gap-y-2">
              {[
                ["/sdk", "Code"],
                ["/login", "Sign in"],
                ["/terms", "Terms"],
                ["/privacy", "Privacy"],
                ["/credits", "Photo credits"],
              ].map(([href, label]) => (
                <Link key={href} href={href!} className="inline-flex min-h-11 items-center underline-offset-4 hover:text-amber-light hover:underline">
                  {t(label!)}
                </Link>
              ))}
            </nav>
          </div>
        </footer>
      </section>
      <MotionToggle />
    </div>
  );
}
