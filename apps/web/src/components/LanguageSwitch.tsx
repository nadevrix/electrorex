"use client";

import { LANGUAGES, setLanguage, useLanguage } from "@/lib/i18n";

/**
 * The language of the site, from the same family as the network switch. Its own label stays in English,
 * so it can be found from any language; each button carries the name of its language.
 */
export function LanguageSwitch({ className = "" }: { className?: string }) {
  const current = useLanguage();
  return (
    <div role="group" aria-label="Language" className={`network ${className}`}>
      {LANGUAGES.map((l) => (
        <button key={l.id} type="button" lang={l.id} title={l.name} className="network-option min-w-9 justify-center px-2" aria-pressed={l.id === current} onClick={() => setLanguage(l.id)}>
          {l.short}
        </button>
      ))}
    </div>
  );
}
