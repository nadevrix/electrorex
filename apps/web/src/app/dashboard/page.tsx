"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, ExternalLink, Plus, RefreshCw, Server, ShieldCheck } from "lucide-react";
import { DashboardShell } from "@/components/DashboardShell";
import { CommunitySupportCard } from "@/components/CommunitySupportCard";
import { apiFetch } from "@/lib/api";

interface ServerRow {
  id: string;
  slug: string;
  name: string;
  chain: string;
  chain_id: number;
  device_count: number;
  online_count: number;
  created_at: string;
}

interface RecentEventRow {
  id: string;
  event_id: string;
  route: string;
  server_slug: string;
  device_slug: string;
  device_wallet: string;
  chain: string;
  action: string;
  sku: string | null;
  amount_text: string;
  currency: string;
  tx_hash: string | null;
  explorer_url: string | null;
  status: string;
  created_at: string;
}

interface Overview {
  user: { username: string };
  defaultChain: string;
  chainStatus: {
    chain: string;
    name: string;
    chainId: number;
    explorerBaseUrl: string;
    registryAddress: string | null;
    liveEnabled: boolean;
    relayerAddress: string | null;
  };
  counts: {
    servers: number;
    devices: number;
    devicesOnline: number;
    events: number;
    eventsConfirmed: number;
    eventsQueued: number;
    eventsFailed: number;
    contracts: number;
    apiKeys: number;
  };
  recentEvents: RecentEventRow[];
}

function StatusBadge({ status }: { status: string }) {
  const styles: Record<string, string> = {
    TX_CONFIRMED: "bg-[#d9efe2] text-[#19724f]",
    OFFCHAIN_SIGNED: "bg-[#eaece8] text-[#111814]",
    QUEUED: "bg-amber-100 text-amber-800",
    FAILED: "bg-red-100 text-red-700",
  };
  return (
    <span
      className={`inline-block rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold ${
        styles[status] ?? "bg-[#f3f4f2] text-[#4a5d53]"
      }`}
    >
      {status}
    </span>
  );
}

export default function DashboardOverviewPage() {
  const [overview, setOverview] = useState<Overview | null>(null);
  const [servers, setServers] = useState<ServerRow[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [name, setName] = useState("");
  const [chain, setChain] = useState<"arbitrum-sepolia" | "arbitrum-one">("arbitrum-sepolia");
  const [slugOverride, setSlugOverride] = useState("");
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [ov, srv] = await Promise.all([
        apiFetch<Overview>("/v1/overview"),
        apiFetch<{ servers: ServerRow[] }>("/v1/servers"),
      ]);
      setOverview(ov);
      setServers(srv.servers);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error cargando el panel");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleCreateServer(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await apiFetch("/v1/servers", {
        method: "POST",
        body: JSON.stringify({
          name,
          chain,
          ...(slugOverride.trim() ? { slug: slugOverride.trim() } : {}),
        }),
      });
      setName("");
      setSlugOverride("");
      setShowAdvanced(false);
      setShowForm(false);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo crear el servidor");
    } finally {
      setBusy(false);
    }
  }

  return (
    <DashboardShell>
      <div className="space-y-7 min-w-0">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="min-w-0">
            <h1 className="text-2xl font-semibold tracking-tight">Panel Principal</h1>
            <p className="mt-1 text-sm text-[#4a5d53]">
              Centro de operaciones de clientes (Servidores), nodos físicos (SP), contratos en Arbitrum y actividad reciente.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => void load()}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-white px-3.5 py-2.5 text-xs font-semibold text-[#111814] hover:bg-[#eaece8] cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              Actualizar
            </button>
            <button
              type="button"
              onClick={() => setShowForm((v) => !v)}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#111814] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#19724f] transition-colors cursor-pointer"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              Crear Servidor
            </button>
          </div>
        </div>

        {/* Network Status Banner (100% factual from backend) */}
        {overview && (
          <div className="rounded-2xl bg-white p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex items-start sm:items-center gap-3 min-w-0">
              <ShieldCheck className="h-5 w-5 text-[#2ca866] shrink-0 mt-0.5 sm:mt-0" aria-hidden="true" />
              <div className="min-w-0 text-xs">
                <div className="font-semibold text-[#111814] flex flex-wrap items-center gap-2">
                  <span>Red activa: {overview.chainStatus.name}</span>
                  <span className="font-mono text-[#4a5d53]">(Chain ID {overview.chainStatus.chainId})</span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                      overview.chainStatus.liveEnabled
                        ? "bg-[#d9efe2] text-[#19724f]"
                        : "bg-amber-100 text-amber-800"
                    }`}
                  >
                    {overview.chainStatus.liveEnabled ? "Relayer On-Chain Activo" : "Modo Firma EIP-712 Local"}
                  </span>
                </div>
                <div className="mt-1 text-[#4a5d53] font-mono break-all">
                  {overview.chainStatus.registryAddress
                    ? `ElectrorexRegistry: ${overview.chainStatus.registryAddress}`
                    : "Contrato ElectrorexRegistry pendiente de configurar en ELECTROREX_REGISTRY_ADDRESS (los eventos se firman con EIP-712 sin inventar hashes)."}
                </div>
              </div>
            </div>

            {overview.chainStatus.registryAddress && (
              <a
                href={`${overview.chainStatus.explorerBaseUrl}/address/${overview.chainStatus.registryAddress}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#19724f] hover:underline shrink-0"
              >
                Ver contrato en Arbiscan
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              </a>
            )}
          </div>
        )}

        {/* 6 Real KPI Cards */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          <div className="rounded-2xl bg-white p-4">
            <div className="text-[11px] text-[#4a5d53]">Servidores</div>
            <div className="mt-1.5 text-2xl font-semibold">{overview?.counts.servers ?? 0}</div>
          </div>
          <div className="rounded-2xl bg-white p-4">
            <div className="text-[11px] text-[#4a5d53]">Nodos SP</div>
            <div className="mt-1.5 text-2xl font-semibold">
              {overview?.counts.devices ?? 0}
              <span className="ml-1.5 text-xs font-mono font-medium text-[#2ca866]">
                ({overview?.counts.devicesOnline ?? 0} on)
              </span>
            </div>
          </div>
          <div className="rounded-2xl bg-white p-4">
            <div className="text-[11px] text-[#4a5d53]">Firmados / TX</div>
            <div className="mt-1.5 text-2xl font-semibold">{overview?.counts.eventsConfirmed ?? 0}</div>
          </div>
          <div className="rounded-2xl bg-white p-4">
            <div className="text-[11px] text-[#4a5d53]">En Cola / Error</div>
            <div className="mt-1.5 text-2xl font-semibold">
              {overview?.counts.eventsQueued ?? 0}
              {(overview?.counts.eventsFailed ?? 0) > 0 && (
                <span className="ml-1.5 text-xs font-mono text-red-600">
                  / {overview?.counts.eventsFailed} err
                </span>
              )}
            </div>
          </div>
          <div className="rounded-2xl bg-white p-4">
            <div className="text-[11px] text-[#4a5d53]">Contratos</div>
            <div className="mt-1.5 text-2xl font-semibold">{overview?.counts.contracts ?? 0}</div>
          </div>
          <div className="rounded-2xl bg-white p-4">
            <div className="text-[11px] text-[#4a5d53]">API Keys</div>
            <div className="mt-1.5 text-2xl font-semibold">{overview?.counts.apiKeys ?? 0}</div>
          </div>
        </div>

        {error && (
          <div role="alert" className="rounded-2xl bg-red-50 px-4 py-3 text-xs font-medium text-red-700">
            {error}
          </div>
        )}

        {/* Create Server Form */}
        {showForm && (
          <form onSubmit={handleCreateServer} className="rounded-2xl bg-white p-5 sm:p-6 space-y-4">
            <div>
              <h2 className="text-sm font-semibold">Nuevo Servidor (Cliente / Proyecto)</h2>
              <p className="text-xs text-[#4a5d53] mt-0.5">
                Creación gratuita (<span className="font-mono">$0.00</span>). Aísla API Keys, Webhooks, Contratos y microcontroladores para este cliente.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="srv-name" className="block text-xs font-medium text-[#4a5d53] mb-1">
                  Nombre del servidor o cliente
                </label>
                <input
                  id="srv-name"
                  required
                  placeholder="ej. Expendedoras Norte"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full rounded-xl bg-[#f3f4f2] px-3.5 py-2.5 text-sm"
                />
              </div>

              <div>
                <label htmlFor="srv-chain" className="block text-xs font-medium text-[#4a5d53] mb-1">
                  Red Arbitrum del proyecto
                </label>
                <select
                  id="srv-chain"
                  value={chain}
                  onChange={(e) => setChain(e.target.value as "arbitrum-sepolia" | "arbitrum-one")}
                  className="w-full rounded-xl bg-[#f3f4f2] px-3.5 py-2.5 text-sm"
                >
                  <option value="arbitrum-sepolia">Arbitrum Sepolia (Testnet · 421614)</option>
                  <option value="arbitrum-one">Arbitrum One (Mainnet · 42161)</option>
                </select>
              </div>
            </div>

            <div>
              <button
                type="button"
                onClick={() => setShowAdvanced((v) => !v)}
                className="text-xs font-medium text-[#4a5d53] hover:text-[#111814] underline cursor-pointer"
              >
                {showAdvanced ? "Ocultar opciones avanzadas" : "Opciones avanzadas (ID de ruta personalizado)"}
              </button>
              {showAdvanced && (
                <div className="mt-2 max-w-xs">
                  <label htmlFor="srv-slug" className="block text-xs text-[#4a5d53] mb-1">
                    ID técnico en ruta (opcional)
                  </label>
                  <input
                    id="srv-slug"
                    placeholder="ej. expendedoras-norte"
                    value={slugOverride}
                    onChange={(e) => setSlugOverride(e.target.value)}
                    className="w-full rounded-xl bg-[#f3f4f2] px-3.5 py-2 font-mono text-xs"
                  />
                </div>
              )}
            </div>

            <div className="flex flex-col-reverse sm:flex-row justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowForm(false)}
                className="rounded-xl px-4 py-2.5 text-xs font-medium text-[#4a5d53] hover:bg-[#f3f4f2] cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={busy}
                className="rounded-xl bg-[#37ad6b] px-5 py-2.5 text-xs font-semibold text-[#0b1810] hover:bg-[#2ca866] cursor-pointer disabled:opacity-60"
              >
                {busy ? "Creando..." : "Guardar Servidor"}
              </button>
            </div>
          </form>
        )}

        {/* Servers Section */}
        <section className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold">Servidores por Cliente</h2>
            <span className="text-xs font-mono text-[#4a5d53]">{servers.length} total</span>
          </div>

          {servers.length === 0 ? (
            <div className="rounded-3xl bg-white p-8 sm:p-12 text-center space-y-4">
              <Server className="h-8 w-8 text-[#2ca866] mx-auto" aria-hidden="true" />
              <div className="space-y-1">
                <h3 className="text-base font-semibold">No tienes servidores aún</h3>
                <p className="text-sm text-[#4a5d53] max-w-md mx-auto">
                  Crea un Servidor para tu primer cliente y genera nodos SP con su propia wallet EVM <span className="font-mono">0x...</span> gratuita en Arbitrum.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowForm(true)}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#111814] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#19724f] cursor-pointer"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                Crear primer servidor
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {servers.map((srv) => (
                <div
                  key={srv.id}
                  className="rounded-2xl bg-white p-5 sm:p-6 flex flex-col justify-between gap-4 hover:shadow-[0_10px_30px_rgba(17,24,20,0.06)] transition-shadow min-w-0"
                >
                  <div className="space-y-2 min-w-0">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="text-base font-semibold truncate">{srv.name}</h3>
                        <div className="mt-0.5 font-mono text-xs text-[#19724f] break-all">
                          {overview?.user.username}/{srv.slug}
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        <span className="rounded-full bg-[#eaece8] px-2.5 py-1 text-[10px] font-mono font-semibold text-[#111814]">
                          {srv.chain === "arbitrum-one" ? "Arbitrum One" : "Arb Sepolia"}
                        </span>
                        <span className="rounded-full bg-[#d9efe2] px-2.5 py-1 text-[11px] font-medium text-[#19724f]">
                          {srv.device_count} SP · {srv.online_count} on
                        </span>
                      </div>
                    </div>

                    <p className="text-xs text-[#4a5d53]">
                      Server Key, API Keys, Contratos Arbitrum y Webhooks aislados para este proyecto.
                    </p>
                  </div>

                  <Link
                    href={`/dashboard/servers/${srv.slug}`}
                    className="inline-flex items-center justify-between gap-2 rounded-xl bg-[#111814] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#19724f] transition-colors"
                  >
                    <span className="truncate">Entrar al Servidor</span>
                    <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                  </Link>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Recent Global Activity Feed */}
        <section className="rounded-2xl bg-white p-5 sm:p-6 space-y-4 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="ov-recent-cap" className="text-base font-semibold">
              Actividad Reciente en Arbitrum
            </h2>
            <Link
              href="/dashboard/activity"
              className="text-xs font-semibold text-[#19724f] hover:underline"
            >
              Ver todo el historial →
            </Link>
          </div>

          <div tabIndex={0} role="region" aria-labelledby="ov-recent-cap" className="table-wrapper">
            <table className="rex-table text-xs">
              <thead>
                <tr className="text-[#4a5d53] border-b border-[#111814]/10">
                  <th scope="col" className="py-2.5 pr-4">Ruta / SP</th>
                  <th scope="col" className="py-2.5 pr-4">Acción / Sujeto</th>
                  <th scope="col" className="py-2.5 pr-4">Valor</th>
                  <th scope="col" className="py-2.5 pr-4">Estado</th>
                  <th scope="col" className="py-2.5">Arbiscan</th>
                </tr>
              </thead>
              <tbody>
                {!overview || overview.recentEvents.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-[#4a5d53]">
                      Aún no hay eventos registrados en tus servidores.
                    </td>
                  </tr>
                ) : (
                  overview.recentEvents.map((ev) => (
                    <tr key={ev.id} className="border-b border-[#111814]/5">
                      <th scope="row" className="py-3 pr-4 font-mono text-[#19724f]">
                        <Link href={`/dashboard/servers/${ev.server_slug}`} className="hover:underline">
                          {ev.server_slug}/{ev.device_slug}
                        </Link>
                      </th>
                      <td data-label="Sujeto" className="py-3 pr-4">
                        <span className="font-mono text-[10px] text-[#4a5d53] mr-1.5">{ev.action}</span>
                        <span className="font-medium">{ev.sku ?? "-"}</span>
                      </td>
                      <td data-label="Valor" className="py-3 pr-4 font-mono">
                        {ev.amount_text} {ev.currency}
                      </td>
                      <td data-label="Estado" className="py-3 pr-4">
                        <StatusBadge status={ev.status} />
                      </td>
                      <td data-label="Arbiscan" className="py-3">
                        {ev.tx_hash && ev.explorer_url ? (
                          <a
                            href={ev.explorer_url}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 font-mono text-[#19724f] hover:underline"
                          >
                            {ev.tx_hash.slice(0, 8)}...{ev.tx_hash.slice(-4)}
                            <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
                          </a>
                        ) : (
                          <span className="text-[#4a5d53] font-mono">—</span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>

        <CommunitySupportCard variant="compact" />
      </div>
    </DashboardShell>
  );
}
