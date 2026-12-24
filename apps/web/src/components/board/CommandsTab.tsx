"use client";

import { useState, type FormEvent } from "react";
import { Empty, Field, Notice, Panel, Status } from "@/components/ui";
import { apiFetch } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { useAction } from "@/lib/hooks";
import { useT } from "@/lib/i18n";
import type { Board, Command } from "@/lib/types";

const hasFields = (value: Record<string, unknown> | null) => Boolean(value && Object.keys(value).length);

export function CommandsTab({ board, commands, reload }: { board: Board; commands: Command[]; reload: () => Promise<void> }) {
  const [action, setAction] = useState("");
  const [params, setParams] = useState("");
  const { busy, error, run } = useAction();
  const t = useT();

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    void run(async () => {
      let parsed: unknown = {};
      if (params.trim()) {
        try {
          parsed = JSON.parse(params);
        } catch {
          throw new Error(t('The details must be written as JSON, for example {"slot": 1}.'));
        }
      }
      await apiFetch(`/v1/devices/${board.id}/commands`, {
        method: "POST",
        body: JSON.stringify({ action: action.trim(), params: parsed, ttlSeconds: 300 }),
      });
      form.reset(); // also forgets that the fields were touched, so they do not turn red
      setAction("");
      setParams("");
      await reload();
    });
  }

  return (
    <div className="grid items-start gap-6 lg:grid-cols-[1fr_1.2fr]">
      <Panel art="bell" title={t("Tell it to do something")} intro={t("The board receives the order in its onCommand function and reports back whether it did it. Your code decides what each word means.")}>
        <form onSubmit={submit} className="space-y-4">
          <Field id="cmd-action" label={t("Order")}>
            <input id="cmd-action" className="field font-mono" required maxLength={64} autoComplete="off" placeholder="OPEN" value={action} onChange={(e) => setAction(e.target.value.toUpperCase())} />
          </Field>
          <Field id="cmd-params" label={t("Details (optional)")} hint={t('JSON your code can read, such as {"slot": 1}.')}>
            <textarea id="cmd-params" className="field" rows={2} spellCheck={false} aria-describedby="cmd-params-hint" value={params} onChange={(e) => setParams(e.target.value)} />
          </Field>
          {error && <Notice tone="bad">{error}</Notice>}
          <button type="submit" disabled={busy || !board.is_active} className="btn btn-amber">
            {busy ? t("Sending…") : t("Send order")}
          </button>
          {!board.is_active && <p className="text-ink-soft">{t("The board is paused. Turn it back on in Settings first.")}</p>}
        </form>
      </Panel>
      <Panel title={t("Sent orders")}>
        {commands.length === 0 ? (
          <Empty art="bell">{t("None yet. If the board is offline when you send one, the order waits up to 5 minutes for it.")}</Empty>
        ) : (
          <ul className="divide-y divide-stone-line">
            {commands.map((c) => (
              <li key={c.id} className="py-4 first:pt-0 last:pb-0">
                <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                  <strong className="min-w-0 break-words font-mono text-[0.95rem]">{c.action}</strong>
                  <Status status={c.status} />
                </div>
                <p className="mt-0.5 text-[0.92rem] text-ink-soft">{formatDateTime(c.created_at)}</p>
                {hasFields(c.params) && <code className="mt-1 block text-[0.85rem] text-ink-soft">{JSON.stringify(c.params)}</code>}
                {hasFields(c.ack_data) && <code className="mt-1 block text-[0.85rem]">{t("Answer: {data}", { data: JSON.stringify(c.ack_data) })}</code>}
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  );
}
