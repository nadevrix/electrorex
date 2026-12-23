"use client";

import { useEffect, useState } from "react";
import { MachineStage } from "@/components/MachineStage";
import { Notice } from "@/components/ui";
import { apiFetch, errorMessage } from "@/lib/api";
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
      .catch((err) => !gone && setError(errorMessage(err, "Could not prepare this machine.")));
    return () => {
      gone = true;
    };
  }, [key]);
  return { view, error };
}

/** What a machine does, one sentence for each rule. */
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

export function MachinePreview({ machine, compact }: { machine: Machine; compact?: boolean }) {
  const { view, error } = useMachineView(machine);
  if (error) return <Notice tone="bad">{error}</Notice>;
  if (!view) return <div className={`slate-card ${compact ? "aspect-[4/4.6]" : "aspect-[4/3] sm:aspect-[16/10]"}`} aria-hidden="true" />;
  return (
    <div className="space-y-4">
      <MachineStage view={view} compact={compact} />
      <Rules rules={view.rules} />
    </div>
  );
}
