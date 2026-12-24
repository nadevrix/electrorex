"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ExternalLink, Maximize2 } from "lucide-react";
import { CopyLine } from "@/components/ui";
import { useT } from "@/lib/i18n";
import { RANGES, Simulation, triggerLabel, type SimulationState } from "@/lib/simulate";
import type { MachineView } from "@/lib/machine";
import { RealBoard } from "@/lib/realBoard";
import type { MachineScene } from "@/scene/machineScene";

const TONE = { event: "text-amber-light font-bold", step: "text-bone", money: "text-rex-light font-semibold", bad: "text-[#ff9b80] font-semibold" };

/** A machine that works in front of whoever is deciding whether to build it. Its rules are the real ones; its money is not. */
export function MachineStage({ view, compact = false, onEnlarge, board }: { view: MachineView; compact?: boolean; onEnlarge?: () => void; board?: { route: string; secret: string; address: string; network: string } }) {
  const t = useT();
  const host = useRef<HTMLDivElement>(null);
  const scene = useRef<MachineScene | null>(null);
  const [look, setLook] = useState<"loading" | "ready" | "flat">("loading");
  // The same machine gives the same key: loading its page again must not start it over.
  const key = JSON.stringify(view.machine);
  const shown = useRef(view);
  shown.current = view;

  const [state, setState] = useState<SimulationState | null>(null);
  const [real, setReal] = useState(false);
  const sim = useRef<Simulation | null>(null);
  useEffect(() => {
    const s = new Simulation(shown.current, () => scene.current, setState);
    sim.current = s;
    setReal(false);
    setState(s.state());
    let gone = false;
    setLook("loading");
    import("@/scene/machineScene")
      .then((m) => (gone || !host.current ? null : m.createMachineScene(host.current, shown.current)))
      .then((made) => {
        if (!made) return;
        if (gone) return made.dispose();
        scene.current = made;
        s.settle();
        setLook("ready");
      })
      .catch(() => !gone && setLook("flat")); // no 3D on this device: the rules still run, in words
    return () => {
      gone = true;
      s.close();
      scene.current?.dispose();
      scene.current = null;
    };
  }, [key]);

  const places = useMemo(() => {
    const { machine, parts } = shown.current;
    const steps = machine.rules.flatMap((r) => r.then);
    const out = new Map<string, string>([["wallet", t("Its wallet")]]);
    for (const p of parts) out.set(`part:${p.id}`, p.label);
    for (const s of steps) if (s.do === "pay" || s.do === "call_contract") out.set(`payee:${s.who}`, s.who);
    if (machine.rules.some((r) => r.when.event === "paid")) out.set("customer", t("Customer"));
    else if (steps.some((s) => s.do === "give_nft")) out.set("customer", t("Recipient"));
    if (steps.some((s) => s.do === "record")) out.set("chain", "Arbitrum");
    return [...out];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, t]);

  function toggle(on: boolean) {
    setReal(on);
    void sim.current?.setReal(on && board ? new RealBoard(board.route, board.secret) : null);
  }

  const buttons = view.machine.rules.map((r, i) => [i, triggerLabel(view, i, t, real && r.when.event === "paid")] as const).filter(([, l]) => l);
  const sensors = view.parts.filter((p) => RANGES[p.kind]);
  const last = useRef<HTMLOListElement>(null);
  useEffect(() => {
    if (last.current) last.current.scrollTop = last.current.scrollHeight;
  }, [state?.log.length]);

  return (
    <div className="slate-card overflow-hidden">
      <div ref={host} className={`stage relative overflow-hidden ${look === "flat" ? "hidden" : compact ? "aspect-[4/3]" : "aspect-[4/3] sm:aspect-[16/8]"}`}>
        {look === "loading" && <p className="absolute inset-0 grid place-items-center font-semibold text-bone-soft">{t("Building the scene…")}</p>}
        {places.map(([place, name]) => (
          <span key={place} data-place={place} className="stage-label">
            {name}
            {place === "wallet" && state && (
              <b>
                {Object.entries(state.balance)
                  .map(([token, n]) => `${Number(n.toFixed(6))} ${token}`)
                  .join(" · ")}
              </b>
            )}
          </span>
        ))}
      </div>
      <div className={`border-t border-white/12 p-4 ${compact ? "" : "grid gap-5 sm:p-5 lg:grid-cols-[1fr_22rem]"}`}>
        <div className="min-w-0">
          <div className="mb-3 flex items-center justify-between gap-3">
            <p className="font-bold text-bone">{t("Try it")}</p>
            {onEnlarge && (
              <button type="button" className="btn btn-slate btn-sm" onClick={onEnlarge}>
                <Maximize2 className="h-4 w-4" aria-hidden="true" /> {t("Enlarge")}
              </button>
            )}
          </div>
          <div className="flex flex-wrap gap-2.5 empty:hidden">
            {buttons.map(([i, label]) => (
              <button key={i} type="button" className="btn btn-amber btn-sm" disabled={real && state?.busy} onClick={() => sim.current?.trigger(i)}>
                {label}
              </button>
            ))}
            {state?.charging && (
              <button type="button" className="btn btn-slate btn-sm" onClick={() => sim.current?.cancelCharge()}>
                {t("Stop waiting")}
              </button>
            )}
          </div>
          {sensors.map((p) => {
            const { min, max } = RANGES[p.kind]!;
            const value = state?.readings[p.id] ?? min;
            const line = view.machine.rules.map((r) => r.when).find((w) => (w.event === "above" || w.event === "below") && w.part === p.id);
            return (
              <label key={p.id} className="mt-4 block text-bone">
                <span className="flex justify-between gap-3 font-semibold">
                  <span>{p.label}</span>
                  <output>
                    {value} {p.unit}
                  </output>
                </span>
                <input type="range" min={min} max={max} value={value} onChange={(e) => sim.current?.read(p.id, Number(e.target.value))} className="mt-1.5 h-8 w-full accent-amber" />
                {line && "value" in line && (
                  <span className="text-[0.9rem] text-bone-soft">
                    {t(line.event === "above" ? "It reacts above {value} {unit}" : "It reacts below {value} {unit}", { value: line.value, unit: p.unit ?? "" })}
                  </span>
                )}
              </label>
            );
          })}
          {board && (
            <div className="mt-5">
              <label className="flex cursor-pointer items-start gap-3 text-bone">
                <input type="checkbox" checked={real} onChange={(e) => toggle(e.target.checked)} className="mt-0.5 h-5 w-5 flex-none accent-amber" />
                <span>
                  <b className="block font-bold">{t("Do it for real on {network}", { network: board.network })}</b>
                  <span className="text-[0.92rem] leading-snug text-bone-soft">{t("This page stands in for the board and uses its wallet, before you even have the board.")}</span>
                </span>
              </label>
              {real && (
                <div className="mt-3 text-ink">
                  <CopyLine value={board.address} what={t("address")} />
                  <p className="mt-2 text-[0.92rem] leading-snug text-bone-soft">{t("Whatever it pays comes out of this wallet, so load it first. Writing to Arbitrum costs it nothing.")}</p>
                </div>
              )}
            </div>
          )}
        </div>
        <div className={`min-w-0 ${compact ? "mt-4" : ""}`}>
          {!compact && <p className="mb-3 font-bold text-bone">{t("What happens")}</p>}
          <ol ref={last} aria-live="polite" className={`space-y-1 overflow-y-auto text-[0.95rem] leading-snug ${compact ? "max-h-24" : "h-36"}`}>
            {state?.log.length ? (
              state.log.map((l) => (
                <li key={l.id} className={TONE[l.tone]}>
                  {l.text}{" "}
                  {l.url && (
                    <a href={l.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 underline">
                      {t("See it")} <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                    </a>
                  )}
                </li>
              ))
            ) : (
              <li className="text-bone-soft">{t("Nothing yet. Try the buttons.")}</li>
            )}
          </ol>
        </div>
      </div>
    </div>
  );
}
