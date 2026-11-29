"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ExternalLink, ShieldAlert, Wallet } from "lucide-react";
import { CopyButton } from "@/components/CopyButton";
import { DashboardShell } from "@/components/DashboardShell";
import { LibrarySelector } from "@/components/LibrarySelector";
import { apiFetch } from "@/lib/api";

interface DeviceDetail {
  device: {
    id: string;
    slug: string;
    name: string;
    route: string;
    chip_type: string;
    server_slug: string;
    server_name: string;
    device_wallet: string;
    device_pda: string;
    walletExplorerUrl: string;
    is_active: boolean;
    is_online: boolean;
    daily_limit_enabled: boolean;
    max_daily_tx: number;
  };
  balances: { solLamports: string; solUi: string; onChainCashCount: string };
  deviceSecret: string;
  serverKey: string;
  events: Array<{
    id: string;
    event_id: string;
    event_type: string;
    sku: string | null;
    amount_text: string;
    currency: string;
    tx_hash: string | null;
    explorer_url: string | null;
    created_at: string;
  }>;
}

export default function DeviceDetailPage() {
  const params = useParams<{ id: string }>();
  const deviceId = params.id;

  const [data, setData] = useState<DeviceDetail | null>(null);
  const [limitEnabled, setLimitEnabled] = useState(false);
  const [maxDailyTx, setMaxDailyTx] = useState("100");
  const [policySaved, setPolicySaved] = useState<string | null>(null);
  const [wdDest, setWdDest] = useState("");
  const [wdResult, setWdResult] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await apiFetch<DeviceDetail>(`/v1/devices/${deviceId}`);
      setData(res);
      setLimitEnabled(res.device.daily_limit_enabled);
      setMaxDailyTx(String(res.device.max_daily_tx));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error cargando microcontrolador");
    }
  }, [deviceId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleKillToggle() {
    if (!data) return;
    await apiFetch(`/v1/devices/${deviceId}/kill`, {
      method: "POST",
      body: JSON.stringify({ isActive: !data.device.is_active }),
    });
    await load();
  }

  async function handleSavePolicy(e: React.FormEvent) {
    e.preventDefault();
    setPolicySaved(null);
    await apiFetch(`/v1/devices/${deviceId}/policy`, {
      method: "POST",
      body: JSON.stringify({
        dailyLimitEnabled: limitEnabled,
        maxDailyTx: Number(maxDailyTx) || 100,
      }),
    });
    setPolicySaved(
      limitEnabled
        ? `Límite manual activado (${maxDailyTx} txs/día)`
        : "Límite manual desactivado"
    );
    await load();
  }

  async function handleWithdraw(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setWdResult(null);
    try {
      const res = await apiFetch<{ solUi: string; txHash: string }>(
        `/v1/devices/${deviceId}/withdraw`,
        {
          method: "POST",
          body: JSON.stringify({ destination: wdDest }),
        }
      );
      setWdResult(`Retiro enviado (${res.solUi} SOL) · TX: ${res.txHash}`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo ejecutar el retiro SOL");
    } finally {
      setBusy(false);
    }
  }

  return (
    <DashboardShell>
      <div className="space-y-7">
        {/* Header */}
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-xs text-[#4a5d53]">
              <Link href="/dashboard" className="hover:underline">
                Mis Servidores
              </Link>
              <span>/</span>
              {data && (
                <Link href={`/dashboard/servers/${data.device.server_slug}`} className="hover:underline">
                  {data.device.server_slug}
                </Link>
              )}
              <span>/</span>
              <span className="font-mono text-[#111814]">{data?.device.slug ?? "..."}</span>
            </div>

            <div className="mt-1 flex flex-wrap items-center gap-3">
              <h1 className="text-2xl font-semibold tracking-tight">
                {data?.device.name ?? "Microcontrolador"}
              </h1>
              {data && (
                <span className="rounded-md bg-white px-2.5 py-0.5 font-mono text-xs text-[#19724f]">
                  {data.device.chip_type}
                </span>
              )}
            </div>

            {data && (
              <p className="mt-1 font-mono text-xs text-[#19724f]">{data.device.route}</p>
            )}
          </div>

          {data && (
            <button
              type="button"
              onClick={() => void handleKillToggle()}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold cursor-pointer ${
                data.device.is_active
                  ? "bg-white text-[#111814] hover:bg-red-50 hover:text-red-700"
                  : "bg-red-600 text-white"
              }`}
            >
              <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
              {data.device.is_active ? "Pausar Chip (Kill Switch)" : "Chip Pausado · Reactivar"}
            </button>
          )}
        </div>

        {error && (
          <div role="alert" className="rounded-2xl bg-red-50 px-4 py-3 text-xs text-red-700">
            {error}
          </div>
        )}

        {/* Highlighted Microcontroller Solana Wallet + Credentials */}
        {data && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div className="lg:col-span-7 rounded-2xl bg-white p-5 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-[#4a5d53]">
                  Wallet Solana Única de este Chip (Public Key en RPC)
                </span>
                <a
                  href={data.device.walletExplorerUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#19724f] hover:underline"
                >
                  Solana Explorer <ExternalLink className="h-3 w-3" aria-hidden="true" />
                </a>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#f3f4f2] px-3.5 py-2.5">
                <code className="font-mono text-xs text-[#111814] break-all">
                  {data.device.device_wallet}
                </code>
                <CopyButton text={data.device.device_wallet} label="Copiar Public Key" />
              </div>
            </div>

            <div className="lg:col-span-5 rounded-2xl bg-white p-5 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-[#4a5d53]">
                  Device Secret individual del SP
                </span>
                <span className="font-mono text-xs font-semibold text-[#19724f]">
                  {data.balances.solUi} SOL
                </span>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#f3f4f2] px-3.5 py-2.5">
                <code className="font-mono text-xs text-[#111814] truncate max-w-[200px]">
                  {data.deviceSecret}
                </code>
                <CopyButton text={data.deviceSecret} label="Copiar Secret" />
              </div>
            </div>
          </div>
        )}

        {/* Native SOL Vault & Withdraw for THIS Microcontroller */}
        {data && (
          <div className="rounded-2xl bg-white p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 className="text-sm font-semibold">Bóveda Nativa SOL de {data.device.name}</h2>
                <p className="text-xs text-[#4a5d53] mt-0.5">
                  Retira los SOL recibidos en la wallet de este microcontrolador hacia cualquier dirección externa (sin gastos extra de ATAs USDC).
                </p>
              </div>
              <div className="rounded-xl bg-[#f3f4f2] px-4 py-2 text-right">
                <div className="text-[11px] text-[#4a5d53]">Saldo SOL</div>
                <div className="text-lg font-semibold font-mono">{data.balances.solUi} SOL</div>
              </div>
            </div>

            <form onSubmit={handleWithdraw} className="flex flex-col sm:flex-row gap-3 max-w-2xl">
              <input
                required
                placeholder="Dirección Solana destino (Wallet externa / Cliente)..."
                value={wdDest}
                onChange={(e) => setWdDest(e.target.value)}
                className="flex-1 rounded-xl bg-[#f3f4f2] px-4 py-2.5 font-mono text-xs"
              />
              <button
                type="submit"
                disabled={busy}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#111814] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#19724f] cursor-pointer"
              >
                <Wallet className="h-4 w-4" aria-hidden="true" />
                Retirar SOL
              </button>
            </form>
            {wdResult && (
              <div className="rounded-xl bg-[#d9efe2] p-3 text-xs font-mono text-[#19724f]">
                {wdResult}
              </div>
            )}
          </div>
        )}

        {/* Library Selector pre-filled for THIS SP */}
        {data && (
          <div className="space-y-3">
            <h2 className="text-base font-semibold">Código y Librería para {data.device.name}</h2>
            <LibrarySelector
              key={data.device.route}
              defaultRoute={data.device.route}
              defaultServerRoute={data.device.route.split("/").slice(0, 2).join("/")}
              defaultDeviceSecret={data.deviceSecret}
              defaultServerKey={data.serverKey}
              defaultServerSlug={data.device.server_slug}
            />
          </div>
        )}

        {/* Optional Manual Daily Limit Toggle (Off by default) */}
        {data && (
          <form onSubmit={handleSavePolicy} className="rounded-2xl bg-white p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 className="text-sm font-semibold">Límite diario manual (Opcional)</h2>
                <p className="text-xs text-[#4a5d53] mt-0.5">
                  Viene desactivado por defecto. Actívalo manualmente solo si quieres restringir firmas/día de este SP específico.
                </p>
              </div>
              <label className="inline-flex items-center gap-2.5 text-xs font-medium cursor-pointer">
                <input
                  type="checkbox"
                  // @ts-expect-error HTML native switch attribute with checkbox fallback
                  switch=""
                  checked={limitEnabled}
                  onChange={(e) => setLimitEnabled(e.target.checked)}
                  className="rex-switch"
                />
                <span>{limitEnabled ? "Activado" : "Desactivado"}</span>
              </label>
            </div>

            {limitEnabled && (
              <div className="flex flex-wrap items-end gap-3">
                <div>
                  <label htmlFor="sp-limit" className="block text-xs text-[#4a5d53] mb-1">
                    Máximo firmas por día
                  </label>
                  <input
                    id="sp-limit"
                    type="number"
                    min={1}
                    max={100000}
                    value={maxDailyTx}
                    onChange={(e) => setMaxDailyTx(e.target.value)}
                    className="w-40 rounded-xl bg-[#f3f4f2] px-3.5 py-2 font-mono text-xs"
                  />
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="submit"
                className="rounded-xl bg-[#111814] px-4 py-2 text-xs font-semibold text-white hover:bg-[#19724f] cursor-pointer"
              >
                Guardar ajuste
              </button>
              {policySaved && <span className="text-xs font-medium text-[#19724f]">{policySaved}</span>}
            </div>
          </form>
        )}

        {/* Scoped Events ONLY for this SP */}
        <div className="rounded-2xl bg-white p-6 space-y-3">
          <h2 id="sp-ev-cap" className="text-sm font-semibold">
            Eventos RPC firmados por {data?.device.slug ?? "este chip"}
          </h2>
          <div tabIndex={0} role="region" aria-labelledby="sp-ev-cap" className="table-wrapper">
            <table className="rex-table text-xs">
              <thead>
                <tr className="text-[#4a5d53] border-b border-[#111814]/10">
                  <th scope="col" className="py-2.5 pr-4">Tipo</th>
                  <th scope="col" className="py-2.5 pr-4">Concepto</th>
                  <th scope="col" className="py-2.5 pr-4">Monto</th>
                  <th scope="col" className="py-2.5">Tx Hash (Explorer)</th>
                </tr>
              </thead>
              <tbody>
                {!data || data.events.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-8 text-center text-[#4a5d53]">
                      Este microcontrolador aún no ha enviado eventos.
                    </td>
                  </tr>
                ) : (
                  data.events.map((ev) => (
                    <tr key={ev.id} className="border-b border-[#111814]/5">
                      <th scope="row" className="py-3 pr-4 font-mono">{ev.event_type}</th>
                      <td data-label="Concepto" className="py-3 pr-4">{ev.sku ?? "-"}</td>
                      <td data-label="Monto" className="py-3 pr-4 font-mono">
                        {ev.amount_text} {ev.currency}
                      </td>
                      <td data-label="Explorer" className="py-3">
                        {ev.tx_hash && (
                          <a
                            href={
                              ev.explorer_url ??
                              `https://explorer.solana.com/tx/${ev.tx_hash}?cluster=devnet`
                            }
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 font-mono text-[#19724f] hover:underline"
                          >
                            {ev.tx_hash.slice(0, 12)}...
                            <ExternalLink className="h-3 w-3" aria-hidden="true" />
                          </a>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </DashboardShell>
  );
}
