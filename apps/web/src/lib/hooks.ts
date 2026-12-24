"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { errorMessage } from "@/lib/api";
import { CHANGED } from "@/lib/assistant";
import { translate } from "@/lib/i18n";

/** Loads data, and loads it again every `everyMs` while the tab is visible. */
export function useLoad<T>(load: () => Promise<T>, everyMs = 0): { data: T | null; error: string | null; reload: () => Promise<void> } {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const latest = useRef(load);
  latest.current = load;

  const reload = useCallback(async () => {
    try {
      setData(await latest.current());
      setError(null);
    } catch (err) {
      setError(errorMessage(err, translate("Could not load this. Try again.")));
    }
  }, []);

  useEffect(() => {
    void reload();
    // The assistant may have changed what this page shows.
    const again = () => void reload();
    window.addEventListener(CHANGED, again);
    return () => window.removeEventListener(CHANGED, again);
  }, [reload]);

  useEffect(() => {
    if (!everyMs) return;
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void reload();
    }, everyMs);
    return () => clearInterval(timer);
  }, [everyMs, reload]);

  return { data, error, reload };
}

/** The open tab lives in the address (?tab=…), so it can be linked and the back button works. */
export function useTab<T extends string>(tabs: readonly T[], fallback: T): [T, (tab: T) => void] {
  const params = useSearchParams();
  const pathname = usePathname();
  const router = useRouter();
  const raw = params.get("tab") as T | null;
  const tab = raw && tabs.includes(raw) ? raw : fallback;
  const open = (next: T) => {
    const address = new URLSearchParams(params);
    address.set("tab", next);
    router.push(`${pathname}?${address}`, { scroll: false });
  };
  return [tab, open];
}

/** Runs a form action: tracks progress and keeps the error to show next to the button. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = useCallback(async (action: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(errorMessage(err, translate("That did not work. Try again.")));
    } finally {
      setBusy(false);
    }
  }, []);
  return { busy, error, run, setError };
}
