"use client";

import { useRef } from "react";
import Link from "next/link";
import { ExternalLink } from "lucide-react";
import { useRex } from "@/components/assistant/Rex";
import { Thing } from "@/components/Thing";
import { Empty, Status } from "@/components/ui";
import { ACTIVITY_THINGS } from "@/lib/art";
import { describeActivity, formatDateTime } from "@/lib/format";
import { useT } from "@/lib/i18n";
import type { ActivityRecord } from "@/lib/types";

/** What the boards did, newest first. `boards` maps a route to its name when several are mixed. */
export function ActivityList({ items, boards, empty }: { items: ActivityRecord[]; boards?: Map<string, { id: string; name: string }>; empty: string }) {
  // What was already here does not move. What happens while someone looks comes in.
  const { available, ask } = useRex();
  const t = useT();
  const old = useRef(new Set(items.map((a) => a.id)));
  if (items.length === 0) return <Empty art="coin">{empty}</Empty>;
  return (
    <ul className="divide-y divide-stone-line">
      {items.map((a) => {
        const { title, detail, icon } = describeActivity(a, t);
        const board = boards?.get(a.route);
        return (
          <li key={a.id} className={`flex gap-4 py-4 first:pt-0 last:pb-0 ${old.current.has(a.id) ? "" : "comes-in"}`}>
            <span className="tile">
              <Thing name={ACTIVITY_THINGS[icon]} width={40} />
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                <p className="min-w-0 break-words">
                  <strong className="font-bold">{title}</strong> <span className="text-ink-soft">{detail}</span>
                </p>
                <Status status={a.status} />
              </div>
              <p className="mt-0.5 flex flex-wrap items-center gap-x-3 text-[0.92rem] text-ink-soft">
                {boards && (board ? <Link href={`/dashboard/board?id=${board.id}`} className="link">{board.name}</Link> : <span>{a.device_slug}</span>)}
                <time dateTime={a.created_at}>{formatDateTime(a.created_at)}</time>
                {a.by_owner && <span>{t("by you, from the dashboard")}</span>}
                {a.explorer_url && a.tx_hash && (
                  <a href={a.explorer_url} target="_blank" rel="noreferrer" className="link inline-flex items-center gap-1">
                    {t("See it on Arbitrum")} <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                  </a>
                )}
              </p>
              {a.error_message && (
                <p className="mt-1.5 break-words text-[0.95rem] text-rust">
                  {a.error_message}{" "}
                  {available && (
                    <button type="button" className="link" onClick={() => ask(t("Why did this fail on {board}, and how do I solve it? {title} {detail}", { board: board?.name ?? a.device_slug, title, detail }))}>
                      {t("Ask Rex")}
                    </button>
                  )}
                </p>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
