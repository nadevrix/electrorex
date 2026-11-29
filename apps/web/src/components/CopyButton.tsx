"use client";

import React, { useRef, useState } from "react";
import { Check, Copy } from "lucide-react";

interface CopyButtonProps {
  text: string;
  label?: string;
  ariaLabel?: string;
  className?: string;
}

function legacyCopy(text: string): boolean {
  const previousFocus = document.activeElement as HTMLElement | null;
  const field = document.createElement("textarea");
  field.value = text;
  field.setAttribute("readonly", "");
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

export function CopyButton({
  text,
  label = "Copiar",
  ariaLabel,
  className = "",
}: CopyButtonProps) {
  const [status, setStatus] = useState<"" | "Copiado" | "Error">("");
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  async function handleCopy() {
    if (!text) return;
    if (timerRef.current) clearTimeout(timerRef.current);

    let ok = false;
    try {
      await navigator.clipboard.writeText(text);
      ok = true;
    } catch {
      ok = legacyCopy(text);
    }

    setStatus(ok ? "Copiado" : "Error");
    timerRef.current = setTimeout(() => setStatus(""), 1800);
  }

  return (
    <span className="rex-copy-wrap">
      <button
        type="button"
        onClick={() => void handleCopy()}
        aria-label={ariaLabel ?? (label || "Copiar valor")}
        className={`inline-flex items-center justify-center gap-1.5 min-w-6 min-h-6 rounded-lg bg-[#f3f4f2] px-3 py-1.5 text-xs font-medium text-[#111814] hover:bg-[#e5e8e3] transition-colors cursor-pointer ${className}`}
      >
        {status === "Copiado" ? (
          <Check className="h-3.5 w-3.5 text-[#2ca866]" aria-hidden="true" />
        ) : (
          <Copy className="h-3.5 w-3.5 text-[#4a5d53]" aria-hidden="true" />
        )}
        {label}
      </button>
      <span
        role="status"
        data-visible={status !== ""}
        className="rex-copy-tip"
      >
        {status}
      </span>
    </span>
  );
}
