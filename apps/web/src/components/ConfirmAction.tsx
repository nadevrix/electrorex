"use client";

import { useState, type ReactNode } from "react";
import { useAction } from "@/lib/hooks";
import { useT } from "@/lib/i18n";

interface Props {
  trigger: ReactNode;
  /** What will happen, in one sentence. */
  message: string;
  confirmLabel: string;
  onConfirm: () => Promise<void>;
  danger?: boolean;
  triggerClassName?: string;
}

/** Button that asks once more before doing something that cannot be undone. */
export function ConfirmAction({ trigger, message, confirmLabel, onConfirm, danger = true, triggerClassName = "btn btn-stone btn-sm" }: Props) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const { busy, error, run, setError } = useAction();

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className={triggerClassName}>
        {trigger}
      </button>
    );
  }
  return (
    <div role="group" aria-label={confirmLabel} className="w-full max-w-md space-y-3 rounded-xl border border-stone-line bg-white/60 p-4">
      <p className="text-[0.95rem]">{message}</p>
      {error && (
        <p role="alert" className="text-[0.95rem] font-semibold text-rust">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-3">
        <button
          type="button"
          autoFocus
          disabled={busy}
          onClick={() =>
            void run(async () => {
              await onConfirm();
              setOpen(false);
            })
          }
          className={`btn btn-sm ${danger ? "btn-rust" : "btn-amber"}`}
        >
          {busy ? t("Working…") : confirmLabel}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            setOpen(false);
            setError(null);
          }}
          className="btn btn-stone btn-sm"
        >
          {t("Cancel")}
        </button>
      </div>
    </div>
  );
}
