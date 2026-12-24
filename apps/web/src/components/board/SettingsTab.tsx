"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ConfirmAction } from "@/components/ConfirmAction";
import { CopyLine, Field, Notice, Panel } from "@/components/ui";
import { apiFetch } from "@/lib/api";
import { useAction } from "@/lib/hooks";
import { useT } from "@/lib/i18n";
import type { BoardInProject, WalletAccess } from "@/lib/types";

function Limits({ board, reload }: { board: BoardInProject; reload: () => Promise<void> }) {
  const t = useT();
  const [access, setAccess] = useState<WalletAccess>(board.wallet_access);
  const [spend, setSpend] = useState(board.daily_spend_limit ?? "");
  const [cap, setCap] = useState(String(board.max_daily_tx));
  const [saved, setSaved] = useState(false);
  const { busy, error, run } = useAction();

  function submit(e: FormEvent) {
    e.preventDefault();
    setSaved(false);
    void run(async () => {
      await apiFetch(`/v1/devices/${board.id}/policy`, {
        method: "POST",
        body: JSON.stringify({
          walletAccess: access,
          dailySpendLimit: spend.trim() ? spend.trim().replace(",", ".") : null,
          dailyLimitEnabled: true,
          maxDailyTx: Number(cap),
        }),
      });
      setSaved(true);
      await reload();
    });
  }

  const options: Array<[WalletAccess, string, string]> = [
    ["OPEN", t("Anything"), t("Pay anyone and use any contract, like a normal wallet.")],
    ["LINKED_ONLY", t("Only approved contracts"), t("It can use the contracts you approved in its project, and nothing else.")],
  ];

  return (
    <form onSubmit={submit} className="space-y-6">
      <fieldset>
        <legend className="mb-1.5 font-semibold">{t("What can it do with its wallet?")}</legend>
        <div className="grid gap-3 sm:grid-cols-2">
          {options.map(([value, title, body]) => (
            <label key={value} className="flex cursor-pointer items-start gap-3 rounded-xl border-2 border-stone-line bg-[#fbf9ef] px-4 py-3 has-checked:border-amber has-checked:bg-[#fff1d0]">
              <input type="radio" name="access" checked={access === value} onChange={() => setAccess(value)} className="mt-0.5 h-5 w-5 flex-none accent-resin" />
              <span className="min-w-0">
                <span className="block font-bold">{title}</span>
                <span className="block text-[0.92rem] leading-snug text-ink-soft">{body}</span>
              </span>
            </label>
          ))}
        </div>
        {access === "LINKED_ONLY" && (
          <p className="mt-2">
            <Link href={`/dashboard/project?slug=${board.server_slug}&tab=contracts`} className="link">
              {t("See the contracts approved in {project}", { project: board.server_name })}
            </Link>
          </p>
        )}
      </fieldset>
      <div className="grid gap-5 sm:grid-cols-2">
        <Field id="limit-spend" label={t("ETH it can spend in 24 hours")} hint={t("Leave it empty for no limit. It counts ETH only, not tokens.")}>
          <input id="limit-spend" className="field" inputMode="decimal" pattern="[0-9]+([.,][0-9]+)?" autoComplete="off" placeholder={t("No limit")} aria-describedby="limit-spend-hint" value={spend} onChange={(e) => setSpend(e.target.value)} />
        </Field>
        <Field id="limit-tx" label={t("Actions in 24 hours")} hint={t("Protects you from code stuck in a loop.")}>
          <input id="limit-tx" className="field" type="number" required min={1} max={1000000} aria-describedby="limit-tx-hint" value={cap} onChange={(e) => setCap(e.target.value)} />
        </Field>
      </div>
      {error && <Notice tone="bad">{error}</Notice>}
      {saved && !error && <Notice tone="good">{t("Saved. The new limits apply from now on.")}</Notice>}
      <button type="submit" disabled={busy} className="btn btn-amber">
        {busy ? t("Saving…") : t("Save limits")}
      </button>
    </form>
  );
}

export function SettingsTab({ board, secret, reload }: { board: BoardInProject; secret: string; reload: () => Promise<void> }) {
  const router = useRouter();
  const t = useT();
  const [visible, setVisible] = useState(false);

  return (
    <div className="space-y-6">
      <Panel art="meter" title={t("Limits")} intro={t("They hold even if someone steals the board.")}>
        <Limits board={board} reload={reload} />
      </Panel>

      <Panel art="key" title={t("Board secret")} intro={t("The board uses it to prove who it is. If it leaks, replace it: the wallet and its money stay the same, and you upload the code again with the new one. The Connect tab has it too, ready to copy.")}>
        <div className="flex flex-wrap items-start gap-4">
          {visible ? (
            <CopyLine value={secret} what={t("secret")} />
          ) : (
            <button type="button" className="btn btn-stone btn-sm" onClick={() => setVisible(true)}>
              {t("Show the secret")}
            </button>
          )}
          <ConfirmAction
            trigger={t("Replace the secret")}
            message={t("The board stops working until you upload the code with the new secret.")}
            confirmLabel={t("Replace it")}
            onConfirm={async () => {
              await apiFetch(`/v1/devices/${board.id}/rotate-secret`, { method: "POST" });
              setVisible(true);
              await reload();
            }}
          />
        </div>
      </Panel>

      <Panel
        art="power"
        title={board.is_active ? t("Pause the board") : t("The board is paused")}
        intro={board.is_active ? t("Its wallet stops signing at once. Nothing is lost, and you can turn it back on.") : t("Its wallet does not sign anything until you turn it back on.")}
      >
        <ConfirmAction
          trigger={board.is_active ? t("Pause it") : t("Turn it on")}
          message={board.is_active ? t("The board will not be able to do anything until you turn it back on.") : t("The board will be able to use its wallet again, within its limits.")}
          confirmLabel={board.is_active ? t("Pause it") : t("Turn it on")}
          danger={board.is_active}
          onConfirm={async () => {
            await apiFetch(`/v1/devices/${board.id}/kill`, { method: "POST", body: JSON.stringify({ isActive: !board.is_active }) });
            await reload();
          }}
        />
      </Panel>

      <Panel title={t("Delete the board")} intro={t("Its wallet is deleted with it, forever. Send out everything it holds first, NFTs included.")}>
        <ConfirmAction
          trigger={t("Delete it")}
          message={t("This deletes {board}, its wallet and its history. Anything left at its address is lost.", { board: board.name })}
          confirmLabel={t("Delete it forever")}
          triggerClassName="btn btn-rust btn-sm"
          onConfirm={async () => {
            await apiFetch(`/v1/servers/${board.server_slug}/devices/${board.id}`, { method: "DELETE" });
            router.replace("/dashboard");
          }}
        />
      </Panel>
    </div>
  );
}
