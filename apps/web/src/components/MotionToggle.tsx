"use client";

import { Pause, Play } from "lucide-react";
import { useT } from "@/lib/i18n";
import { setMotion, useMotion } from "@/lib/motion";

/** Stops everything that moves on the page, and remembers it. */
export function MotionToggle() {
  const on = useMotion();
  const t = useT();
  return (
    <button type="button" onClick={() => setMotion(!on)} className="btn btn-slate btn-sm fixed bottom-4 left-4 z-40">
      {on ? <Pause className="h-4 w-4" aria-hidden="true" /> : <Play className="h-4 w-4" aria-hidden="true" />}
      <span className="sr-only sm:not-sr-only">{on ? t("Pause motion") : t("Play motion")}</span>
    </button>
  );
}
