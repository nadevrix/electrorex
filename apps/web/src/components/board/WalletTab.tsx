"use client";

import { useMemo, useState, type FormEvent } from "react";
import { ExternalLink } from "lucide-react";
import qrcode from "qrcode-generator";
import { ActivityList } from "@/components/ActivityList";
import { CopyButton } from "@/components/CopyButton";
import { MoneyArrives } from "@/components/MoneyArrives";
import { Field, Loading, Notice, Panel } from "@/components/ui";
import { apiFetch } from "@/lib/api";
import { formatAmount } from "@/lib/format";
import { useAction, useLoad } from "@/lib/hooks";
import { T, useT } from "@/lib/i18n";
import { faucetOf, useNetwork } from "@/lib/network";
import type { ActivityRecord, Board, Wallet } from "@/lib/types";

const ADDRESS = "0x[0-9a-fA-F]{40}";
const OTHER = "other";

function AddressQr({ address }: { address: string }) {
  const t = useT();
  const path = useMemo(() => {
    const qr = qrcode(0, "M");
    qr.addData(address);
    qr.make();
    const n = qr.getModuleCount();
    let d = "";
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (qr.isDark(y, x)) d += `M${x} ${y}h1v1h-1z`;
    return { d, n };
  }, [address]);
  return (
    <svg viewBox={`-2 -2 ${path.n + 4} ${path.n + 4}`} role="img" aria-label={t("QR code for the wallet address")} className="h-36 w-36 flex-none rounded-xl bg-white" shapeRendering="crispEdges">
      <path d={path.d} fill="#1b1206" />
    </svg>
  );
}

function SendForm({ board, wallet, onSent }: { board: Board; wallet: Wallet; onSent: () => Promise<void> }) {
  const t = useT();
  const [what, setWhat] = useState<string>(wallet.symbol);
  const [amount, setAmount] = useState("");
  const [token, setToken] = useState("");
  const [tokenId, setTokenId] = useState("");
  const [to, setTo] = useState("");
  const [sent, setSent] = useState(false);
  const { busy, error, run } = useAction();
  const isNft = what === "nft";

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    setSent(false);
    void run(async () => {
      const body = isNft
        ? { contract: token.trim(), token_id: tokenId.trim(), to: to.trim() }
        : { to: to.trim(), amount: amount.trim().replace(",", "."), ...(what === wallet.symbol ? {} : { token: what === OTHER ? token.trim() : what }) };
      await apiFetch(`/v1/devices/${board.id}/wallet/${isNft ? "send-nft" : "send"}`, { method: "POST", body: JSON.stringify(body) });
      setSent(true);
      form.reset();
      setAmount("");
      setTokenId("");
      setTo("");
      await onSent();
    });
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="send-what" label={t("What to send")}>
          <select id="send-what" className="field" value={what} onChange={(e) => setWhat(e.target.value)}>
            <option value={wallet.symbol}>{wallet.symbol}</option>
            {wallet.tokens.map((t) => (
              <option key={t.symbol} value={t.symbol}>
                {t.symbol}
              </option>
            ))}
            <option value={OTHER}>{t("Another token")}</option>
            <option value="nft">{t("An NFT")}</option>
          </select>
        </Field>
        {isNft ? (
          <Field id="send-id" label={t("Item number")}>
            <input id="send-id" className="field" required inputMode="numeric" pattern="[0-9]+" autoComplete="off" placeholder="42" value={tokenId} onChange={(e) => setTokenId(e.target.value)} />
          </Field>
        ) : (
          <Field id="send-amount" label={t("Amount")}>
            <input id="send-amount" className="field" required inputMode="decimal" pattern="[0-9]+([.,][0-9]+)?" autoComplete="off" placeholder="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </Field>
        )}
      </div>
      {(isNft || what === OTHER) && (
        <Field id="send-token" label={isNft ? t("Collection address") : t("Token address")}>
          <input id="send-token" className="field font-mono text-sm" required pattern={ADDRESS} spellCheck={false} autoComplete="off" placeholder="0x…" value={token} onChange={(e) => setToken(e.target.value)} />
        </Field>
      )}
      <Field id="send-to" label={t("Send to")} hint={t("An Arbitrum address. Double-check it: sending cannot be undone.")}>
        <input id="send-to" className="field font-mono text-sm" required pattern={ADDRESS} spellCheck={false} autoComplete="off" placeholder="0x…" aria-describedby="send-to-hint" value={to} onChange={(e) => setTo(e.target.value)} />
      </Field>
      {error && <Notice tone="bad">{error}</Notice>}
      {sent && !error && <Notice tone="good">{t("On its way. It will appear below in a moment.")}</Notice>}
      <button type="submit" disabled={busy} className="btn btn-amber">
        {busy ? t("Sending…") : t("Send")}
      </button>
    </form>
  );
}

export function WalletTab({ board, activity, reload }: { board: Board; activity: ActivityRecord[]; reload: () => Promise<void> }) {
  const { data: wallet, error, reload: reloadWallet } = useLoad(() => apiFetch<Wallet>(`/v1/devices/${board.id}/wallet`), 8000);
  const { networks } = useNetwork();
  const t = useT();

  if (!wallet) return error ? <Notice tone="bad">{error}</Notice> : <Loading what={t("the wallet")} />;
  const network = networks.find((n) => n.key === wallet.chain);
  const faucet = faucetOf(wallet.chain);
  const empty = wallet.balance_wei === "0" && wallet.tokens.every((t) => t.balance_raw === "0");

  return (
    <div className="space-y-6">
      <section aria-label={t("Balance")} className="amber-card p-6 sm:p-8">
        <MoneyArrives balance={wallet.balance} symbol={wallet.symbol} />
        <div className="flex flex-wrap items-start justify-between gap-x-10 gap-y-6">
          <div className="min-w-0">
            <p className="display text-[clamp(2.3rem,7vw,3.6rem)]">
              {formatAmount(wallet.balance)} {wallet.symbol}
            </p>
            {wallet.tokens.map((t) => (
              <p key={t.symbol} className="mt-1 text-xl font-bold">
                {formatAmount(t.balance)} {t.symbol}
              </p>
            ))}
            {wallet.daily_spend_limit !== null && (
              <p className="mt-4 max-w-sm font-medium">
                {t("The board has spent {spent} of the {limit} {symbol} it can spend in 24 hours.", { spent: formatAmount(wallet.spent_today), limit: formatAmount(wallet.daily_spend_limit), symbol: wallet.symbol })}
              </p>
            )}
          </div>
          <AddressQr address={wallet.address} />
        </div>
        <div className="mt-6 flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-amber-ink/20 pt-4">
          <code className="min-w-0 text-[0.9rem] font-medium">{wallet.address}</code>
          <CopyButton text={wallet.address} what={t("address")} tone="amber" />
          <a href={wallet.explorer_url} target="_blank" rel="noreferrer" className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-amber-ink/12 px-3 text-sm font-semibold hover:bg-amber-ink/20">
            {t("See it on Arbitrum")} <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
          </a>
        </div>
      </section>

      <div className="grid items-start gap-6 lg:grid-cols-2">
        <Panel art="coin" title={t("Load it")} intro={empty ? t("The wallet is empty, so the board cannot pay for anything yet.") : t("Anyone can send money to this wallet.")}>
          <ol className="list-decimal space-y-3 pl-5 leading-relaxed marker:font-bold">
            <li>{t("Copy the address above, or scan its QR code.")}</li>
            {network?.testnet !== false ? (
              <li>
                <T values={{ a: <a href={faucet ?? undefined} target="_blank" rel="noreferrer" className="link" />, network: network?.name ?? t("the test network") }}>
                  {faucet ? "Get free test ETH from <a>this faucet</a>, or send it from your own wallet on {network}." : "Send test ETH from your own wallet on {network}."}
                </T>
              </li>
            ) : (
              <li>{t("Send ETH or tokens to it from your own wallet, on the {network} network.", { network: network.name })}</li>
            )}
            <li>{t("The balance updates here on its own.")}</li>
          </ol>
          <p className="mt-4 leading-relaxed text-ink-soft">{t("It pays for what the board buys. The network fees are on us.")}</p>
        </Panel>
        <Panel art="wallet" title={t("Send from it")} intro={t("You can move the money out whenever you want. Your board's limits do not apply to you.")}>
          <SendForm
            board={board}
            wallet={wallet}
            onSent={async () => {
              await Promise.all([reload(), reloadWallet()]);
            }}
          />
        </Panel>
      </div>

      <Panel title={t("What it did")}>
        <ActivityList items={activity} empty={t("Nothing yet. When the board pays, buys or receives an order from you, it shows up here.")} />
      </Panel>
    </div>
  );
}
