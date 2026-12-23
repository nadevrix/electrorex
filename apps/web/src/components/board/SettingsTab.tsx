"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ConfirmAction } from "@/components/ConfirmAction";
import { CopyLine, Field, Notice, Panel } from "@/components/ui";
import { apiFetch } from "@/lib/api";
import { useAction } from "@/lib/hooks";
import type { BoardInProject, WalletAccess } from "@/lib/types";

function Limits({ board, reload }: { board: BoardInProject; reload: () => Promise<void> }) {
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
    ["OPEN", "Anything", "Pay anyone and use any contract, like a normal wallet."],
    ["LINKED_ONLY", "Only approved contracts", "It can use the contracts you approved in its project, and nothing else."],
  ];

  return (
    <form onSubmit={submit} className="space-y-6">
      <fieldset>
        <legend className="mb-1.5 font-semibold">What can it do with its wallet?</legend>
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
              See the contracts approved in {board.server_name}
            </Link>
          </p>
        )}
      </fieldset>
      <div className="grid gap-5 sm:grid-cols-2">
        <Field id="limit-spend" label="ETH it can spend in 24 hours" hint="Leave it empty for no limit. It counts ETH only, not tokens.">
          <input id="limit-spend" className="field" inputMode="decimal" pattern="[0-9]+([.,][0-9]+)?" autoComplete="off" placeholder="No limit" aria-describedby="limit-spend-hint" value={spend} onChange={(e) => setSpend(e.target.value)} />
        </Field>
        <Field id="limit-tx" label="Actions in 24 hours" hint="Protects you from a program stuck in a loop.">
          <input id="limit-tx" className="field" type="number" required min={1} max={1000000} aria-describedby="limit-tx-hint" value={cap} onChange={(e) => setCap(e.target.value)} />
        </Field>
      </div>
      {error && <Notice tone="bad">{error}</Notice>}
      {saved && !error && <Notice tone="good">Saved. The new limits apply from now on.</Notice>}
      <button type="submit" disabled={busy} className="btn btn-amber">
        {busy ? "Saving…" : "Save limits"}
      </button>
    </form>
  );
}

export function SettingsTab({ board, secret, reload }: { board: BoardInProject; secret: string; reload: () => Promise<void> }) {
  const router = useRouter();
  const [visible, setVisible] = useState(false);

  return (
    <div className="space-y-6">
      <Panel art="meter" title="Limits" intro="They hold even if someone steals the board.">
        <Limits board={board} reload={reload} />
      </Panel>

      <Panel art="key" title="Secret of the board" intro="The board proves who it is with it. If it leaks, replace it: the wallet and its money stay the same, and you upload the code again with the new one. The Connect section has it too, ready to copy.">
        <div className="flex flex-wrap items-start gap-4">
          {visible ? (
            <CopyLine value={secret} what="secret" />
          ) : (
            <button type="button" className="btn btn-stone btn-sm" onClick={() => setVisible(true)}>
              Show the secret
            </button>
          )}
          <ConfirmAction
            trigger="Replace the secret"
            message="The board stops working until you upload the code with the new secret."
            confirmLabel="Replace it"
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
        title={board.is_active ? "Pause the board" : "The board is paused"}
        intro={board.is_active ? "Its wallet stops signing at once. Nothing is lost, and you can turn it on again." : "Its wallet does not sign anything until you turn it on again."}
      >
        <ConfirmAction
          trigger={board.is_active ? "Pause it" : "Turn it on"}
          message={board.is_active ? "The board will not be able to do anything until you turn it on again." : "The board will be able to use its wallet again, within its limits."}
          confirmLabel={board.is_active ? "Pause it" : "Turn it on"}
          danger={board.is_active}
          onConfirm={async () => {
            await apiFetch(`/v1/devices/${board.id}/kill`, { method: "POST", body: JSON.stringify({ isActive: !board.is_active }) });
            await reload();
          }}
        />
      </Panel>

      <Panel title="Delete the board" intro="Its wallet is deleted with it, forever. Send out everything it holds first, NFTs included.">
        <ConfirmAction
          trigger="Delete it"
          message={`This deletes ${board.name}, its wallet and its history. Anything left at its address is lost.`}
          confirmLabel="Delete it forever"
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
