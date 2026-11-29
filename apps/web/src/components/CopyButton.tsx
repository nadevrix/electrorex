"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { Check, Copy } from "lucide-react";

interface CopyButtonProps {
  text: string;
  targetId?: string;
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
  targetId,
  label = "Copiar",
  ariaLabel,
  className = "",
}: CopyButtonProps) {
  const [statusText, setStatusText] = useState("");
  const [copiedOk, setCopiedOk] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastMsgRef = useRef("");
  const buttonRef = useRef<HTMLButtonElement | null>(null);

  const performCopy = useCallback(async (valueOverride?: string) => {
    const value = (valueOverride ?? text).trim();
    if (!value) return;
    if (timerRef.current) clearTimeout(timerRef.current);

    let ok = false;
    try {
      await navigator.clipboard.writeText(value);
      ok = true;
    } catch {
      ok = legacyCopy(value);
    }

    let message = ok ? "Copiado" : "Copy failed";
    if (message === lastMsgRef.current) {
      message += "\u00A0";
    }
    lastMsgRef.current = message;

    setCopiedOk(ok);
    setStatusText("");
    requestAnimationFrame(() => setStatusText(message));
    timerRef.current = setTimeout(() => {
      setCopiedOk(false);
      setStatusText("");
    }, 2000);
  }, [text]);

  useEffect(() => {
    if (!targetId || !buttonRef.current) return;
    const btn = buttonRef.current;

    const readTargetText = (el: HTMLElement | null): string => {
      if (!el) return text;
      if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
        return el.value.trim();
      }
      return el.innerText.trim() || text;
    };

    if ("CommandEvent" in window) {
      const onCommand = (ev: Event) => {
        const cmdEv = ev as Event & { command?: string; source?: EventTarget | null; target?: EventTarget | null };
        if (cmdEv.command !== "--copy" || cmdEv.source !== btn) return;
        const targetEl = cmdEv.target instanceof HTMLElement ? cmdEv.target : document.getElementById(targetId);
        void performCopy(readTargetText(targetEl));
      };
      document.addEventListener("command", onCommand, true);
      return () => document.removeEventListener("command", onCommand, true);
    }

    const onFallbackClick = (ev: MouseEvent) => {
      if (ev.defaultPrevented) return;
      const targetEl = document.getElementById(targetId);
      void performCopy(readTargetText(targetEl));
    };
    btn.addEventListener("click", onFallbackClick);
    return () => btn.removeEventListener("click", onFallbackClick);
  }, [targetId, text, performCopy]);

  const invokerProps = targetId
    ? ({ command: "--copy", commandfor: targetId } as Record<string, string>)
    : {};

  // Per accessibility guidance: only apply aria-label when the button is icon-only
  const accessibleLabel = label ? undefined : (ariaLabel ?? "Copiar valor");

  return (
    <span className="rex-copy-wrap">
      <button
        ref={buttonRef}
        type="button"
        onClick={targetId ? undefined : () => void performCopy()}
        aria-label={accessibleLabel}
        data-copied={copiedOk ? "" : undefined}
        data-failed={!copiedOk && statusText !== "" ? "" : undefined}
        className={`inline-flex items-center justify-center gap-1.5 min-w-6 min-h-6 rounded-lg bg-[#f3f4f2] px-3 py-1.5 text-xs font-medium text-[#111814] hover:bg-[#e5e8e3] transition-colors cursor-pointer ${className}`}
        {...invokerProps}
      >
        {copiedOk ? (
          <Check className="h-3.5 w-3.5 text-[#2ca866]" aria-hidden="true" />
        ) : (
          <Copy className="h-3.5 w-3.5 text-[#4a5d53]" aria-hidden="true" />
        )}
        {label}
      </button>
      <span
        role="status"
        data-visible={statusText !== ""}
        data-failed={!copiedOk && statusText !== "" ? "true" : undefined}
        className="rex-copy-tip"
      >
        {statusText}
      </span>
    </span>
  );
}
