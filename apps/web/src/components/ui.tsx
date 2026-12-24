"use client";

import type { ReactNode } from "react";
import { CircleAlert, CircleCheck, Clock, Info, PauseCircle, Radio, TriangleAlert } from "lucide-react";
import { CopyButton } from "@/components/CopyButton";
import { LiveThing } from "@/components/LiveThing";
import { OnceThing } from "@/components/OnceThing";
import { Thing } from "@/components/Thing";
import type { ThingName } from "@/lib/art";
import { timeAgo } from "@/lib/format";
import { translate, useT, type Translate } from "@/lib/i18n";
import type { Board } from "@/lib/types";

export function PageHead({ title, children, action, art }: { title: ReactNode; children?: ReactNode; action?: ReactNode; art?: ThingName }) {
  return (
    <div className="mb-7 flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
      <div className="flex min-w-0 max-w-3xl items-center gap-4 sm:gap-6">
        {art && <OnceThing name={art} width={130} className="h-16 w-20 flex-none sm:h-24 sm:w-32" />}
        <div className="min-w-0">
          <h1 className="display carved break-words text-[clamp(1.7rem,4vw,2.5rem)]">{title}</h1>
          {children && <div className="mt-2 text-[1.05rem] leading-relaxed text-ink-soft">{children}</div>}
        </div>
      </div>
      {action}
    </div>
  );
}

export function Panel({ title, intro, children, art, className = "" }: { title?: string; intro?: ReactNode; children: ReactNode; art?: ThingName; className?: string }) {
  return (
    <section className={`slab-card min-w-0 p-5 sm:p-7 ${className}`}>
      <div className="flex items-start gap-4 sm:gap-5">
        {art && <OnceThing name={art} width={90} className="h-14 w-16 flex-none sm:h-16 sm:w-20" />}
        <div className="min-w-0">
          {title && <h2 className="text-xl font-extrabold">{title}</h2>}
          {intro && <p className="mt-1.5 max-w-2xl leading-relaxed text-ink-soft">{intro}</p>}
        </div>
      </div>
      <div className={title ? "mt-5" : ""}>{children}</div>
    </section>
  );
}

/** A label, a control and its help, wired for screen readers through `id`. */
export function Field({ id, label, hint, children }: { id: string; label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <label htmlFor={id} className="mb-1.5 block font-semibold">
        {label}
      </label>
      {children}
      {hint && (
        <p id={`${id}-hint`} className="mt-1.5 text-[0.92rem] leading-snug text-ink-soft">
          {hint}
        </p>
      )}
    </div>
  );
}

export function Notice({ tone = "info", children }: { tone?: "info" | "good" | "bad"; children: ReactNode }) {
  const style = {
    info: { Icon: Info, className: "border-[#b98a3a] bg-[#fff3d6]" },
    good: { Icon: CircleCheck, className: "border-rex bg-[#dff3e4]" },
    bad: { Icon: TriangleAlert, className: "border-rust bg-[#fbe3da]" },
  }[tone];
  return (
    <div role={tone === "bad" ? "alert" : "status"} className={`flex gap-3 rounded-xl border-l-4 px-4 py-3 leading-relaxed text-ink ${style.className}`}>
      <style.Icon className="mt-0.5 h-5 w-5 flex-none" aria-hidden="true" />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

/** A list with nothing in it yet: what will be here, and how to get it. */
export function Empty({ art, children, action }: { art: ThingName; children: ReactNode; action?: ReactNode }) {
  return (
    <div className="py-6 text-center">
      <OnceThing name={art} width={200} className="h-28" />
      <p className="mx-auto mt-4 max-w-md leading-relaxed text-ink-soft">{children}</p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function Loading({ what }: { what: string }) {
  const t = useT();
  return (
    <div role="status" className="waits py-10 text-center text-ink-soft">
      <LiveThing name="dino" playing width={150} className="mx-auto w-36" />
      <p className="mt-2">{t("Loading {what}…", { what })}</p>
    </div>
  );
}

/** A long address, key or secret that wraps on narrow screens, with its copy button. */
export function CopyLine({ value, what }: { value: string; what: string }) {
  return (
    <div className="flex min-w-0 items-center gap-3 rounded-xl border border-stone-line bg-[#fbf9ef] py-2 pl-4 pr-2">
      <code className="min-w-0 flex-1 text-[0.85rem] leading-relaxed">{value}</code>
      <CopyButton text={value} what={what} />
    </div>
  );
}

const STATUS: Record<string, { label: string; Icon: typeof Clock; className: string }> = {
  QUEUED: { label: "On its way", Icon: Clock, className: "text-resin" },
  SUBMITTED: { label: "On its way", Icon: Clock, className: "text-resin" },
  TX_CONFIRMED: { label: "Confirmed", Icon: CircleCheck, className: "text-rex-deep" },
  OFFCHAIN_SIGNED: { label: "Signed, not sent", Icon: Clock, className: "text-ink-soft" },
  FAILED: { label: "Failed", Icon: CircleAlert, className: "text-rust" },
  PENDING: { label: "Waiting for the board", Icon: Clock, className: "text-resin" },
  ACK_OK: { label: "Done", Icon: CircleCheck, className: "text-rex-deep" },
  EXPIRED: { label: "Expired", Icon: Clock, className: "text-ink-soft" },
};
export const statusLabel = (status: string, t: Translate = translate) => t(STATUS[status]?.label ?? status);

export function Status({ status }: { status: string }) {
  const t = useT();
  const { label, Icon, className } = STATUS[status] ?? { label: status, Icon: Info, className: "text-ink-soft" };
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap text-[0.92rem] font-bold ${className}`}>
      <Icon className="h-4 w-4" aria-hidden="true" />
      {t(label)}
    </span>
  );
}

/** Whether the board is alive, in words and not only in colour. */
export function BoardState({ board }: { board: Pick<Board, "is_active" | "is_online" | "last_seen_at"> }) {
  const t = useT();
  if (!board.is_active) {
    return (
      <span className="inline-flex items-center gap-1.5 font-bold text-rust">
        <PauseCircle className="h-4 w-4" aria-hidden="true" /> {t("Paused")}
      </span>
    );
  }
  if (board.is_online) {
    return (
      <span className="inline-flex items-center gap-1.5 font-bold text-rex-deep">
        <Radio className="beats h-4 w-4" aria-hidden="true" /> {t("Online")}
      </span>
    );
  }
  return <span className="inline-flex items-center font-semibold text-ink-soft">{board.last_seen_at ? t("Last seen {when}", { when: timeAgo(board.last_seen_at, t) }) : t("Not connected yet")}</span>;
}

/** The labels of the tabs are given in English and shown in the language in use. */
export function Tabs<T extends string>({ tabs, current, onChange, label }: { tabs: ReadonlyArray<{ id: T; label: string }>; current: T; onChange: (tab: T) => void; label: string }) {
  const t = useT();
  return (
    <nav aria-label={label} className="tabs slate mb-6">
      {tabs.map((tab) => (
        <button key={tab.id} type="button" className="tab" aria-current={tab.id === current ? "page" : undefined} onClick={() => onChange(tab.id)}>
          {t(tab.label)}
        </button>
      ))}
    </nav>
  );
}
