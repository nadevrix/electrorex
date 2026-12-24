"use client";

import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { MachineStage } from "@/components/MachineStage";
import { Notice } from "@/components/ui";
import { apiFetch, errorMessage } from "@/lib/api";
import { translate, useT } from "@/lib/i18n";
import type { Machine, MachineView } from "@/lib/machine";

/** The wires and the program of a machine that is not saved anywhere yet. */
export function useMachineView(machine: Machine | null): { view: MachineView | null; error: string | null } {
  const [view, setView] = useState<MachineView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const key = machine && JSON.stringify(machine);
  useEffect(() => {
    if (!key) return;
    let gone = false;
    setView(null);
    setError(null);
    apiFetch<MachineView>("/v1/machines/view", { method: "POST", body: key })
      .then((v) => !gone && setView(v))
      .catch((err) => !gone && setError(errorMessage(err, translate("Could not prepare this machine."))));
    return () => {
      gone = true;
    };
  }, [key]);
  return { view, error };
}

/** What a machine does, one sentence for each rule. The sentences come from the server, in English, and so does the word that joins them. */
export function Rules({ rules, className = "" }: { rules: MachineView["rules"]; className?: string }) {
  return (
    <ol className={`space-y-3 leading-relaxed ${className}`}>
      {rules.map((r, i) => (
        <li key={i}>
          <strong className="font-bold">{r.when}:</strong> {r.then.join(", then ")}.
        </li>
      ))}
    </ol>
  );
}

/** The same machine, over everything and as large as the screen lets it be. */
function Enlarged({ view, onClose }: { view: MachineView; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const t = useT();
  useEffect(() => dialog.current?.showModal(), []);
  return (
    // Escape closes this, and not also the panel that it was opened from.
    <dialog ref={dialog} className="stage-large" aria-label={view.machine.title} onClose={onClose} onKeyDown={(e) => e.stopPropagation()} onClick={(e) => e.target === dialog.current && dialog.current.close()}>
      <header className="flex items-center justify-between gap-3 py-1 pl-4 pr-1.5">
        <h2 className="min-w-0 truncate text-lg font-extrabold text-bone">{view.machine.title}</h2>
        <button type="button" className="rex-icon flex-none" onClick={() => dialog.current?.close()} aria-label={t("Close")} title={t("Close")}>
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
      </header>
      <MachineStage view={view} />
    </dialog>
  );
}

export function MachinePreview({ machine, compact }: { machine: Machine; compact?: boolean }) {
  const { view, error } = useMachineView(machine);
  const [large, setLarge] = useState(false);
  if (error) return <Notice tone="bad">{error}</Notice>;
  if (!view) return <div className={`slate-card ${compact ? "aspect-[4/4.6]" : "aspect-[4/3] sm:aspect-[16/10]"}`} aria-hidden="true" />;
  return (
    <div className="space-y-4">
      {/* One 3D scene at a time: while the large one is open, the small one rests. */}
      {large ? <Enlarged view={view} onClose={() => setLarge(false)} /> : <MachineStage view={view} compact={compact} onEnlarge={compact ? () => setLarge(true) : undefined} />}
      <Rules rules={view.rules} />
    </div>
  );
}
