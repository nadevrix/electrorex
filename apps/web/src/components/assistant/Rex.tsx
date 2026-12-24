"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { ArrowUp, Trash2, X } from "lucide-react";
import { ProposalCard } from "@/components/assistant/ProposalCard";
import { Notice } from "@/components/ui";
import { apiFetch, errorMessage, getToken } from "@/lib/api";
import type { AssistantMessage, Proposal } from "@/lib/assistant";
import { translate, useT } from "@/lib/i18n";
import { examplesIn, type Machine } from "@/lib/machine";

interface RexContext {
  /** False on a server without a model: then nothing of the assistant is shown. */
  available: boolean;
  /** Opens the panel, and asks something if there is something to ask. */
  ask: (message?: string) => void;
}
const Context = createContext<RexContext>({ available: false, ask: () => undefined });
export const useRex = () => useContext(Context);

type Starter = { ask: string; machine?: Machine };
const FOR_A_BOARD = ["What is this board doing?", "Why did the last payment fail?", "Add a light that turns on when it is paid", "Let it spend at most 0.01 ETH a day"];

function Face({ className = "" }: { className?: string }) {
  return <img src="/art/rex-face.webp" alt="" width={192} height={192} className={className} />;
}

/** The assistant lives next to the pages, so a conversation goes on while someone moves around. */
export function RexProvider({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const params = useSearchParams();
  const t = useT();
  const board = pathname?.startsWith("/dashboard/board") && !pathname.startsWith("/dashboard/boards") ? params.get("id") : null;
  const [available, setAvailable] = useState(false);
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<AssistantMessage[]>([]);
  const [waiting, setWaiting] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [text, setText] = useState("");
  const dialog = useRef<HTMLElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const opener = useRef<Element | null>(null);
  const list = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!getToken()) return;
    apiFetch<{ available: boolean; messages: AssistantMessage[] }>("/v1/assistant")
      .then((r) => {
        setAvailable(r.available);
        setMessages(r.messages);
      })
      .catch(() => undefined); // the dashboard works the same without it
  }, []);

  /** After a while, whoever waits deserves to know why. */
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!waiting) return setSlow(false);
    const timer = setTimeout(() => setSlow(true), 9000);
    return () => clearTimeout(timer);
  }, [waiting]);

  const busy = useRef(false);
  const send = useCallback(
    async (message: string, machine?: Machine) => {
      if (busy.current || !message.trim()) return;
      busy.current = true;
      setWaiting(message.trim());
      setError(null);
      try {
        const r = await apiFetch<{ messages: AssistantMessage[] }>("/v1/assistant", { method: "POST", body: JSON.stringify({ message: message.trim(), ...(board && { board }), ...(machine && { machine }) }) });
        setMessages((old) => [...old, ...r.messages]);
      } catch (err) {
        setError(errorMessage(err, translate("Rex did not answer. Try again.")));
        if (!machine) setText((now) => now || message.trim()); // so nobody has to write it again
      } finally {
        busy.current = false;
        setWaiting(null);
      }
    },
    [board]
  );

  const ask = useCallback(
    (message?: string) => {
      opener.current = document.activeElement;
      setOpen(true);
      if (message) void send(message);
    },
    [send]
  );
  const close = () => {
    setOpen(false);
    if (opener.current instanceof HTMLElement) opener.current.focus();
  };

  useEffect(() => {
    if (open) field.current?.focus({ preventScroll: true });
  }, [open]);
  useEffect(() => {
    // What was just asked at the top, and its answer below.
    const items = list.current?.querySelectorAll("[data-from]");
    const mine = items && [...items].filter((el) => (el as HTMLElement).dataset.from === "user").at(-1);
    if (open && list.current && mine) list.current.scrollTo({ top: (mine as HTMLElement).offsetTop - 12 });
  }, [open, messages.length, waiting]);

  async function clear() {
    await apiFetch("/v1/assistant", { method: "DELETE" }).catch(() => undefined);
    setMessages([]);
    setError(null);
    field.current?.focus();
  }
  function submit(e: FormEvent) {
    e.preventDefault();
    if (busy.current) return;
    const message = text;
    setText("");
    void send(message);
  }

  const lastMachine = messages.filter((m) => m.proposal?.type === "machine").at(-1)?.id;
  const context = useMemo(() => ({ available, ask }), [available, ask]);
  // What is asked is sent as it is shown. The ready ones bring their machine, so they work even when the model has no answers left.
  const starters = useMemo<Starter[]>(() => (board && !error ? FOR_A_BOARD.map((ask) => ({ ask: t(ask) })) : examplesIn(t).map(({ ask, machine }) => ({ ask, machine }))), [board, error, t]);

  return (
    <Context.Provider value={context}>
      <div className={open ? "rex-open" : ""}>{children}</div>
      {available && !open && (
        <button type="button" onClick={() => ask()} className="rex-button">
          <Face className="h-13 w-13" />
          <span>{t("Ask Rex")}</span>
        </button>
      )}
      {open && (
        <aside ref={dialog} aria-label={t("Rex, the assistant")} className="rex-panel" onKeyDown={(e) => e.key === "Escape" && close()}>
          <header className="slate flex items-center gap-3 px-4 py-2.5">
            <Face className={`h-12 w-12 flex-none ${waiting ? "rex-thinks" : ""}`} />
            <div className="min-w-0 flex-1">
              <h2 className="text-lg font-extrabold leading-tight">Rex</h2>
              <p className="text-[0.88rem] leading-tight text-bone-soft">{t("Nothing happens until you say yes.")}</p>
            </div>
            {messages.length > 0 && (
              <button type="button" className="rex-icon" onClick={() => void clear()} aria-label={t("Clear the conversation")} title={t("Clear the conversation")}>
                <Trash2 className="h-5 w-5" aria-hidden="true" />
              </button>
            )}
            <button type="button" className="rex-icon" onClick={close} aria-label={t("Close")} title={t("Close")}>
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          </header>

          <div ref={list} className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4" aria-live="polite">
            {messages.length === 0 && !waiting && (
              <p className="text-[1.05rem] leading-relaxed">
                {board ? t("Ask me about this board, or tell me what it should do.") : t("Tell me what you want to build. I will choose the parts, work out the wiring and write the code.")}
              </p>
            )}
            {messages.map((m) => (
              <div key={m.id} data-from={m.role} className={m.role === "user" ? "rex-you" : "rex-says"}>
                <p className="whitespace-pre-line break-words">{plain(m.content)}</p>
                {m.proposal && (
                  <ProposalCard
                    message={m as AssistantMessage & { proposal: Proposal }}
                    alive={m.id === lastMachine && m.outcome !== "done"}
                    onOutcome={(outcome) => setMessages((old) => old.map((x) => (x.id === m.id ? { ...x, outcome } : x)))}
                  />
                )}
              </div>
            ))}
            {waiting && (
              <>
                <p data-from="user" className="rex-you break-words">
                  {waiting}
                </p>
                <p className="rex-says text-ink-soft">
                  <span className="rex-dots">{slow ? t("This is taking longer than usual, but your question is in line") : t("Rex is thinking")}</span>
                </p>
              </>
            )}
            {error && <Notice tone="bad">{error}</Notice>}
            {(messages.length === 0 || error) && !waiting && (
              <ul className="mt-5 grid gap-2.5">
                {starters.map((s) => (
                  <li key={s.ask}>
                    <button type="button" className="rex-starter" onClick={() => void send(s.ask, s.machine)}>
                      {s.ask}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <form onSubmit={submit} className="border-t border-stone-line p-3">
            <label htmlFor="rex-message" className="sr-only">
              {t("Message to Rex")}
            </label>
            <div className="flex items-end gap-2">
              <textarea
                id="rex-message"
                ref={field}
                rows={2}
                maxLength={1000}
                className="field min-h-0 flex-1 resize-none font-sans!"
                placeholder={t("In your own words, in any language")}
                value={text}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) submit(e);
                }}
              />
              <button type="submit" className="btn btn-amber flex-none px-3.5" disabled={Boolean(waiting) || !text.trim()} aria-label={t("Send")}>
                <ArrowUp className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>
            <p className="mt-2 text-[0.85rem] leading-snug text-ink-soft">{t("Rex is an AI and can be wrong. It never sees your keys or moves money.")}</p>
          </form>
        </aside>
      )}
    </Context.Provider>
  );
}

/** Models like asterisks; the panel shows plain words. */
const plain = (text: string) => text.replace(/\*\*(.+?)\*\*/g, "$1").replace(/^#+\s*/gm, "").replace(/`([^`]+)`/g, "$1");
