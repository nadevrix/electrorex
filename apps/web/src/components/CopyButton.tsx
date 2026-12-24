"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Copy } from "lucide-react";
import { useT } from "@/lib/i18n";

function legacyCopy(text: string): boolean {
  const previousFocus = document.activeElement as HTMLElement | null;
  const field = document.createElement("textarea");
  field.value = text;
  field.readOnly = true;
  field.style.cssText = "position:fixed;inset-block-start:0;opacity:0";
  document.body.append(field);
  field.select();
  try {
    return document.execCommand("copy");
  } finally {
    field.remove();
    previousFocus?.focus({ preventScroll: true });
  }
}

/** Copies `text`. `what` completes the name for screen readers: "Copy address". It comes already in the language in use. */
export function CopyButton({ text, what, tone = "stone" }: { text: string; what: string; tone?: "stone" | "slate" | "amber" }) {
  const t = useT();
  const [state, setState] = useState<"idle" | "done" | "failed">("idle");
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  async function copy() {
    let ok = true;
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      ok = legacyCopy(text);
    }
    setState(ok ? "done" : "failed");
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setState("idle"), 2000);
  }

  const tones = {
    stone: "bg-ink/8 text-ink hover:bg-ink/15",
    slate: "bg-white/12 text-bone hover:bg-white/20",
    amber: "bg-amber-ink/12 text-amber-ink hover:bg-amber-ink/20",
  };
  return (
    <button
      type="button"
      onClick={() => void copy()}
      aria-label={t("Copy {what}", { what })}
      className={`inline-flex min-h-9 flex-none items-center gap-1.5 rounded-lg px-3 text-sm font-semibold ${tones[tone]}`}
    >
      {state === "done" ? <Check className="h-4 w-4" aria-hidden="true" /> : <Copy className="h-4 w-4" aria-hidden="true" />}
      <span role="status">{state === "done" ? t("Copied") : state === "failed" ? t("Select and copy it") : t("Copy")}</span>
    </button>
  );
}
