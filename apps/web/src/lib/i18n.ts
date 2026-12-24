"use client";

import { cloneElement, createElement, Fragment, isValidElement, useSyncExternalStore, type ReactNode } from "react";
import { es } from "@/lib/locales/es";
import { pt } from "@/lib/locales/pt";

/**
 * The languages of the site. English is the main one: it is what the server renders and what is shown
 * until the person chooses another. The others are dictionaries keyed by the English text.
 */
export const LANGUAGES = [
  { id: "en", short: "EN", name: "English", locale: "en-US" },
  { id: "es", short: "ES", name: "Español", locale: "es-419" },
  { id: "pt", short: "PT", name: "Português", locale: "pt-BR" },
] as const;
export type Language = (typeof LANGUAGES)[number]["id"];

/** Turns English text into the language in use. `{name}` in the text is replaced by `values.name`. */
export type Translate = (text: string, values?: Record<string, string | number>) => string;

const WORDS: Record<Language, Record<string, string> | null> = { en: null, es, pt };
const STORED = "electrorex_lang";
const CHANGED = "electrorex:lang";

let language: Language = "en";
let started = false;

const isLanguage = (value: string | null): value is Language => LANGUAGES.some((l) => l.id === value);

function stored(): Language {
  try {
    const value = localStorage.getItem(STORED);
    return isLanguage(value) ? value : "en";
  } catch {
    return "en"; // private window
  }
}

function use(next: Language): void {
  if (next === language) return;
  language = next;
  document.documentElement.lang = next;
  window.dispatchEvent(new Event(CHANGED));
}

/** What is stored is read when the first component starts listening, after the page has its code: the first render is always English. */
function subscribe(changed: () => void): () => void {
  if (!started) {
    started = true;
    language = stored();
    document.documentElement.lang = language;
    window.addEventListener("storage", (e) => e.key === STORED && use(stored())); // chosen in another tab
  }
  window.addEventListener(CHANGED, changed);
  return () => window.removeEventListener(CHANGED, changed);
}

export function setLanguage(next: Language): void {
  try {
    localStorage.setItem(STORED, next);
  } catch {
    // Private window: it lasts until the page is closed.
  }
  use(next);
}

const fill = (text: string, values?: Record<string, string | number>) =>
  values ? text.replace(/\{(\w+)\}/g, (whole, name: string) => (name in values ? String(values[name]) : whole)) : text;

function translator(id: Language): Translate {
  const words = WORDS[id];
  // Text without an entry stays in English, so a missing translation never breaks a screen.
  return (text, values) => fill(words && Object.hasOwn(words, text) ? words[text]! : text, values);
}
const TRANSLATORS: Record<Language, Translate> = { en: translator("en"), es: translator("es"), pt: translator("pt") };

/** The language in use, for code outside React. */
export const currentLanguage = (): Language => language;

/** How dates are written in the language in use. */
export const currentLocale = (): string => LANGUAGES.find((l) => l.id === language)!.locale;

/** Translates with the language in use at this moment, for code outside React. */
export const translate: Translate = (text, values) => TRANSLATORS[language](text, values);

export function useLanguage(): Language {
  return useSyncExternalStore(subscribe, currentLanguage, () => "en");
}

/** `const t = useT(); t("Board name")`. The function is the same one while the language does not change. */
export function useT(): Translate {
  return TRANSLATORS[useLanguage()];
}

const MARK = /<(\w+)>(.*?)<\/\1>|\{(\w+)\}/g;

/** Puts React nodes into translated text: `{name}` becomes `values.name`, and `<a>words</a>` becomes the element `values.a` around the words. */
function rich(text: string, values: Record<string, ReactNode>): ReactNode {
  const out: ReactNode[] = [];
  let at = 0;
  for (const mark of text.matchAll(MARK)) {
    const [whole, tag, inside = "", name = ""] = mark;
    const start = mark.index ?? 0;
    out.push(text.slice(at, start));
    if (tag) {
      const around = values[tag];
      out.push(isValidElement(around) ? cloneElement(around, undefined, rich(inside, values)) : rich(inside, values));
    } else out.push(name in values ? values[name] : whole);
    at = start + whole.length;
  }
  out.push(text.slice(at));
  return createElement(Fragment, null, ...out);
}

/**
 * Translated text as a component, for pages that render on the server and for sentences with a link or
 * emphasis inside: `<T values={{ a: <Link href="/sdk" className="link" /> }}>{"See <a>the code</a>."}</T>`.
 * The whole sentence is one entry, so each language can put the link where it belongs.
 */
export function T({ children, values }: { children: string; values?: Record<string, ReactNode> }): ReactNode {
  const text = useT()(children);
  return values ? rich(text, values) : text;
}
