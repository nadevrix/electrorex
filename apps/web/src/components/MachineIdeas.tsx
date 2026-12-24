"use client";

import { useMemo, useState } from "react";
import { MachinePreview } from "@/components/MachineView";
import { Thing } from "@/components/Thing";
import { Notice } from "@/components/ui";
import { useAction } from "@/lib/hooks";
import { useT } from "@/lib/i18n";
import { examplesIn, type Machine } from "@/lib/machine";

/** Ready machines to look at and to start from. They ask nothing of the assistant. */
export function MachineIdeas({ onPick, button }: { onPick: (machine: Machine) => Promise<void>; button?: string }) {
  const t = useT();
  const [chosen, setChosen] = useState<string | null>(null);
  const { busy, error, run } = useAction();
  const examples = useMemo(() => examplesIn(t), [t]);
  const example = examples.find((e) => e.id === chosen);
  return (
    <div className="space-y-6">
      <ul className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {examples.map((e) => (
          <li key={e.id} className="min-w-0">
            <button
              type="button"
              aria-pressed={chosen === e.id}
              onClick={() => setChosen(e.id)}
              className="idea flex h-full w-full flex-col rounded-xl border-2 border-stone-line bg-[#fbf9ef] p-3 text-center aria-pressed:border-amber aria-pressed:bg-[#fff1d0] sm:p-4"
            >
              <Thing name={e.art} width={200} className="mx-auto h-24 w-auto max-w-[90%] sm:h-28" />
              <span className="mt-2 block font-bold leading-snug">{e.name}</span>
              <span className="mt-1 block text-[0.88rem] leading-snug text-ink-soft">{e.body}</span>
            </button>
          </li>
        ))}
      </ul>
      {example && (
        <div className="space-y-4">
          <MachinePreview machine={example.machine} />
          {error && <Notice tone="bad">{error}</Notice>}
          <button type="button" className="btn btn-amber" disabled={busy} onClick={() => void run(() => onPick(example.machine))}>
            {busy ? t("One moment…") : (button ?? t("Use this one"))}
          </button>
        </div>
      )}
    </div>
  );
}
