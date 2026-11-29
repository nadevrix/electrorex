"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ExternalLink, Send, ShieldAlert, Wallet } from "lucide-react";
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
    chain: string;
    signing_mode: "CUSTODIAL_HMAC" | "EDGE_ECDSA";
    server_slug: string;
    server_name: string;
    device_wallet: string;
    owner_address: string;
    onchain_registered: boolean;
    walletExplorerUrl: string;
    is_active: boolean;
    is_online: boolean;
    daily_limit_enabled: boolean;
    max_daily_tx: number;
  };
  balances: {
    chain: string;
    chainId: number;
    ethWei: string;
    ethFormatted: string;
    onChainNonce: string;
    isRegisteredOnChain: boolean;
  };
  deviceSecret: string;
  serverKey: string;
  events: Array<{
    id: string;
    event_id: string;
    action: string;
    event_type: string;
    sku: string | null;
    amount_text: string;
    currency: string;
    function_name: string | null;
    tx_hash: string | null;
    explorer_url: string | null;
    status: string;
    created_at: string;
  }>;
  commands: Array<{
    id: string;
    action: string;
    sku: string;
    slot: number;
    status: string;
    expires_at: string;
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

  const [cmdAction, setCmdAction] = useState("ACTUATE");
  const [cmdSku, setCmdSku] = useState("slot-1");
  const [cmdSlot, setCmdSlot] = useState("1");
  const [cmdResult, setCmdResult] = useState<string | null>(null);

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

  async function handleSendCommand(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setCmdResult(null);
    try {
      const res = await apiFetch<{
        command: { id: string; deliveredSockets: number };
      }>(`/v1/devices/${deviceId}/commands`, {
        method: "POST",
        body: JSON.stringify({
          action: cmdAction,
          sku: cmdSku,
          slot: Number(cmdSlot) || 1,
          ttlSeconds: 90,
        }),
      });
      setCmdResult(
        `Orden ${res.command.id} enviada (${res.command.deliveredSockets} sockets activos; disponible por polling HTTP si está offline).`
      );
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo enviar la orden");
    } finally {
      setBusy(false);
    }
  }

  async function handleWithdraw(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setWdResult(null);
    try {
      const res = await apiFetch<{ ethFormatted: string; txHash: string }>(
        `/v1/devices/${deviceId}/withdraw`,
        {
          method: "POST",
          body: JSON.stringify({ destination: wdDest }),
        }
      );
      setWdResult(`Retiro enviado (${res.ethFormatted} ETH) · TX: ${res.txHash}`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo ejecutar el retiro en Arbitrum");
    } finally {
      setBusy(false);
    }
  }

  return (
    <DashboardShell>
      <div className="space-y-6 min-w-0">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#4a5d53]">
              <Link href="/dashboard" className="hover:underline">
                Panel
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

            <div className="mt-1 flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-semibold tracking-tight">
                {data?.device.name ?? "Microcontrolador"}
              </h1>
              {data && (
                <>
                  <span className="rounded-md bg-white px-2.5 py-0.5 font-mono text-xs text-[#19724f]">
                    {data.device.chip_type}
                  </span>
                  <span className="rounded-md bg-[#eaece8] px-2.5 py-0.5 font-mono text-[11px] text-[#111814]">
                    {data.device.signing_mode}
                  </span>
                </>
              )}
            </div>

            {data && (
              <p className="mt-1 font-mono text-xs text-[#19724f] break-all">{data.device.route}</p>
            )}
          </div>

          {data && (
            <button
              type="button"
              onClick={() => void handleKillToggle()}
              className={`inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-xs font-semibold cursor-pointer shrink-0 ${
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

        {/* Microcontroller EVM Wallet & Secret (Mobile-safe wrapping) */}
        {data && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div className="lg:col-span-7 rounded-2xl bg-white p-5 space-y-2 min-w-0">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-medium text-[#4a5d53]">
                  Wallet EVM Única ({data.balances.chain}) · Nonce {data.balances.onChainNonce}
                </span>
                <a
                  href={data.device.walletExplorerUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#19724f] hover:underline"
                >
                  Arbiscan <ExternalLink className="h-3 w-3" aria-hidden="true" />
                </a>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#f3f4f2] px-3.5 py-2.5 min-w-0">
                <code className="font-mono text-xs text-[#111814] break-all min-w-0 flex-1">
                  {data.device.device_wallet}
                </code>
                <CopyButton text={data.device.device_wallet} label="Copiar" ariaLabel="Copiar dirección EVM" />
              </div>
            </div>

            <div className="lg:col-span-5 rounded-2xl bg-white p-5 space-y-2 min-w-0">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-medium text-[#4a5d53]">
                  Device Secret individual del SP
                </span>
                <span className="font-mono text-xs font-semibold text-[#19724f]">
                  {data.balances.ethFormatted} ETH
                </span>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#f3f4f2] px-3.5 py-2.5 min-w-0">
                <code className="font-mono text-xs text-[#111814] break-all min-w-0 flex-1">
                  {data.deviceSecret}
                </code>
                <CopyButton text={data.deviceSecret} label="Copiar" ariaLabel="Copiar Device Secret" />
              </div>
            </div>
          </div>
        )}

        {/* Bidirectional Remote Command (CMD -> ACK) */}
        {data && (
          <div className="rounded-2xl bg-white p-5 sm:p-6 space-y-4">
            <div>
              <h2 className="text-sm font-semibold">Enviar Orden Remota al Chip (CMD → ACK)</h2>
              <p className="text-xs text-[#4a5d53] mt-0.5">
                Entrega instantánea vía WebSocket <span className="font-mono">WSS</span> o por polling HTTP con expiración automática.
              </p>
            </div>

            <form onSubmit={handleSendCommand} className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <input
                required
                value={cmdAction}
                onChange={(e) => setCmdAction(e.target.value)}
                placeholder="Acción (ACTUATE / DISPENSE)"
                className="rounded-xl bg-[#f3f4f2] px-3.5 py-2.5 font-mono text-xs"
              />
              <input
                value={cmdSku}
                onChange={(e) => setCmdSku(e.target.value)}
                placeholder="Sujeto / SKU"
                className="rounded-xl bg-[#f3f4f2] px-3.5 py-2.5 text-xs"
              />
              <input
                type="number"
                min={1}
                value={cmdSlot}
                onChange={(e) => setCmdSlot(e.target.value)}
                placeholder="Slot"
                className="rounded-xl bg-[#f3f4f2] px-3.5 py-2.5 font-mono text-xs"
              />
              <button
                type="submit"
                disabled={busy}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#111814] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#19724f] cursor-pointer"
              >
                <Send className="h-3.5 w-3.5" aria-hidden="true" />
                Enviar CMD
              </button>
            </form>

            {cmdResult && (
              <div className="rounded-xl bg-[#d9efe2] p-3 text-xs font-mono text-[#19724f] break-all">
                {cmdResult}
              </div>
            )}

            {data.commands.length > 0 && (
              <div className="space-y-1.5 pt-2">
                {data.commands.slice(0, 5).map((c) => (
                  <div
                    key={c.id}
                    className="flex flex-wrap items-center justify-between gap-2 text-xs border-b border-[#111814]/5 pb-1.5"
                  >
                    <span className="font-mono">
                      {c.action} · {c.sku || "-"} (slot {c.slot})
                    </span>
                    <span className="font-mono font-semibold text-[#19724f]">{c.status}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Native ETH Withdraw (Arbitrum) */}
        {data && (
          <div className="rounded-2xl bg-white p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="min-w-0">
                <h2 className="text-sm font-semibold">Saldo Nativo EVM de {data.device.name}</h2>
                <p className="text-xs text-[#4a5d53] mt-0.5">
                  Si este nodo recibió ETH en Arbitrum, retíralo hacia una wallet externa <span className="font-mono">0x...</span>. (Las operaciones normales del hardware usan <span className="font-mono">0 ETH</span>).
                </p>
              </div>
              <div className="rounded-xl bg-[#f3f4f2] px-4 py-2 text-right">
                <div className="text-[11px] text-[#4a5d53]">Saldo ETH</div>
                <div className="text-lg font-semibold font-mono">{data.balances.ethFormatted} ETH</div>
              </div>
            </div>

            <form onSubmit={handleWithdraw} className="flex flex-col sm:flex-row gap-3 max-w-2xl">
              <input
                required
                placeholder="Dirección EVM destino (0x...)"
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
                Retirar ETH
              </button>
            </form>
            {wdResult && (
              <div className="rounded-xl bg-[#d9efe2] p-3 text-xs font-mono text-[#19724f] break-all">
                {wdResult}
              </div>
            )}
          </div>
        )}

        {/* Library Selector pre-filled for THIS SP */}
        {data && (
          <div className="space-y-3 min-w-0">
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

        {/* Optional Manual Daily Limit Toggle */}
        {data && (
          <form onSubmit={handleSavePolicy} className="rounded-2xl bg-white p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 className="text-sm font-semibold">Límite diario manual (Opcional)</h2>
                <p className="text-xs text-[#4a5d53] mt-0.5">
                  Viene desactivado por defecto. Actívalo manualmente si quieres topar transacciones diarias de este SP.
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
        <div className="rounded-2xl bg-white p-5 sm:p-6 space-y-3">
          <h2 id="sp-ev-cap" className="text-sm font-semibold">
            Eventos Arbitrum de {data?.device.slug ?? "este chip"}
          </h2>
          <div tabIndex={0} role="region" aria-labelledby="sp-ev-cap" className="table-wrapper">
            <table className="rex-table text-xs">
              <thead>
                <tr className="text-[#4a5d53] border-b border-[#111814]/10">
                  <th scope="col" className="py-2.5 pr-4">Acción</th>
                  <th scope="col" className="py-2.5 pr-4">Sujeto / Función</th>
                  <th scope="col" className="py-2.5 pr-4">Valor</th>
                  <th scope="col" className="py-2.5 pr-4">Estado</th>
                  <th scope="col" className="py-2.5">Arbiscan</th>
                </tr>
              </thead>
              <tbody>
                {!data || data.events.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-[#4a5d53]">
                      Este microcontrolador aún no ha enviado eventos.
                    </td>
                  </tr>
                ) : (
                  data.events.map((ev) => (
                    <tr key={ev.id} className="border-b border-[#111814]/5">
                      <th scope="row" className="py-3 pr-4 font-mono">{ev.action}</th>
                      <td data-label="Sujeto" className="py-3 pr-4">
                        {ev.function_name ? `${ev.function_name}()` : (ev.sku ?? "-")}
                      </td>
                      <td data-label="Valor" className="py-3 pr-4 font-mono">
                        {ev.amount_text} {ev.currency}
                      </td>
                      <td data-label="Estado" className="py-3 pr-4 font-mono">
                        {ev.status}
                      </td>
                      <td data-label="Arbiscan" className="py-3">
                        {ev.tx_hash && ev.explorer_url ? (
                          <a
                            href={ev.explorer_url}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 font-mono text-[#19724f] hover:underline"
                          >
                            {ev.tx_hash.slice(0, 10)}...{ev.tx_hash.slice(-4)}
                            <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
                          </a>
                        ) : (
                          <span className="font-mono text-[#4a5d53]">—</span>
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
