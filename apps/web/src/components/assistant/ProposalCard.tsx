"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { CircleCheck } from "lucide-react";
import { MachinePreview } from "@/components/MachineView";
import { Notice } from "@/components/ui";
import { apiFetch } from "@/lib/api";
import { CHANGED, carryOut, wording, type AssistantMessage, type Proposal } from "@/lib/assistant";
import { useAction } from "@/lib/hooks";
import { useT } from "@/lib/i18n";

/** What the assistant prepared, waiting for a yes. Only the last machine is alive: one 3D scene is enough. */
export function ProposalCard({ message, alive, onOutcome }: { message: AssistantMessage & { proposal: Proposal }; alive: boolean; onOutcome: (outcome: "done" | "dismissed") => void }) {
  const router = useRouter();
  const t = useT();
  const { busy, error, run } = useAction();
  const [open, setOpen] = useState(false);
  const { proposal: p, outcome } = message;
  const words = wording(p, t);

  const settle = async (next: "done" | "dismissed") => {
    onOutcome(next);
    // It only serves to remember it: what matters is already done.
    await apiFetch(`/v1/assistant/${message.id}/outcome`, { method: "POST", body: JSON.stringify({ outcome: next }) }).catch(() => undefined);
  };
  const accept = (proposal: Proposal) =>
    run(async () => {
      const next = await carryOut(proposal);
      await settle("done");
      window.dispatchEvent(new Event(CHANGED));
      if (next) router.push(next);
    });

  return (
    <article className="slab-card mt-3 min-w-0 p-4" aria-label={words.title}>
      <h3 className="break-words text-lg font-extrabold leading-tight">{words.title}</h3>
      <div className="mt-1.5 space-y-1 leading-snug text-ink-soft">
        {words.lines.map((l) => (
          <p key={l} className="break-words">
            {l}
          </p>
        ))}
      </div>
      {p.type === "machine" && outcome !== "dismissed" && (
        <div className="mt-3">
          {alive || open ? (
            <MachinePreview machine={p.machine} compact />
          ) : (
            <button type="button" className="link" onClick={() => setOpen(true)}>
              {t("See it working")}
            </button>
          )}
        </div>
      )}
      {error && (
        <div className="mt-3">
          <Notice tone="bad">{error}</Notice>
        </div>
      )}
      {outcome === "done" ? (
        <p className="mt-3 inline-flex items-center gap-1.5 font-bold text-rex-deep">
          <CircleCheck className="h-4 w-4" aria-hidden="true" /> {words.done}
        </p>
      ) : outcome === "dismissed" ? (
        <p className="mt-3 font-semibold text-ink-soft">{t("You said no. Nothing changed.")}</p>
      ) : (
        <div className="mt-4 flex flex-wrap gap-2.5">
          <button type="button" className="btn btn-amber btn-sm" disabled={busy} onClick={() => void accept(p)}>
            {busy ? t("One moment…") : words.button}
          </button>
          {p.type === "machine" && p.board && (
            <button type="button" className="btn btn-stone btn-sm" disabled={busy} onClick={() => void accept({ ...p, board: null })}>
              {t("Put it on a new board")}
            </button>
          )}
          <button type="button" className="btn btn-stone btn-sm" disabled={busy} onClick={() => void settle("dismissed")}>
            {t("No, thanks")}
          </button>
        </div>
      )}
    </article>
  );
}
