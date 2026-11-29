"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ExternalLink, RefreshCw } from "lucide-react";
import { DashboardShell } from "@/components/DashboardShell";
import { apiFetch } from "@/lib/api";

interface EventRow {
  id: string;
  event_id: string;
  route: string;
  server_slug: string;
  device_slug: string;
  device_wallet: string;
  chain: string;
  action: string;
  event_type: string;
  sku: string | null;
  amount_text: string;
  currency: string;
  contract_target: string | null;
  function_name: string | null;
  tx_hash: string | null;
  explorer_url: string | null;
  status: string;
  error_message: string | null;
  created_at: string;
}

interface ServerRow {
  slug: string;
  name: string;
}

export default function DashboardActivityPage() {
  const [events, setEvents] = useState<EventRow[]>([]);
  const [servers, setServers] = useState<ServerRow[]>([]);
  const [serverFilter, setServerFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const q = new URLSearchParams({ limit: "100" });
      if (serverFilter) q.set("server", serverFilter);
      const [evRes, srvRes] = await Promise.all([
        apiFetch<{ events: EventRow[] }>(`/v1/events?${q.toString()}`),
        apiFetch<{ servers: ServerRow[] }>("/v1/servers"),
      ]);
      setEvents(evRes.events);
      setServers(srvRes.servers);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error cargando actividad");
    }
  }, [serverFilter]);

  useEffect(() => {
    void load();
  }, [load]);

  const filtered =
    statusFilter === "ALL" ? events : events.filter((ev) => ev.status === statusFilter);

  return (
    <DashboardShell>
      <div className="space-y-6 min-w-0">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">Actividad Arbitrum</h1>
            <p className="mt-1 text-sm text-[#4a5d53]">
              Historial consolidado de registros e intenciones de contrato ejecutadas por tus microcontroladores.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void load()}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-white px-4 py-2.5 text-xs font-semibold hover:bg-[#eaece8] cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Actualizar
          </button>
        </div>

        <div className="rounded-2xl bg-white p-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label htmlFor="act-srv" className="block text-[11px] font-medium text-[#4a5d53] mb-1">
              Filtrar por Servidor (Cliente)
            </label>
            <select
              id="act-srv"
              value={serverFilter}
              onChange={(e) => setServerFilter(e.target.value)}
              className="w-full rounded-xl bg-[#f3f4f2] px-3 py-2 text-xs"
            >
              <option value="">Todos los servidores</option>
              {servers.map((s) => (
                <option key={s.slug} value={s.slug}>
                  {s.name} ({s.slug})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="act-status" className="block text-[11px] font-medium text-[#4a5d53] mb-1">
              Filtrar por Estado
            </label>
            <select
              id="act-status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="w-full rounded-xl bg-[#f3f4f2] px-3 py-2 text-xs"
            >
              <option value="ALL">Todos los estados</option>
              <option value="TX_CONFIRMED">TX_CONFIRMED (On-Chain)</option>
              <option value="OFFCHAIN_SIGNED">OFFCHAIN_SIGNED (EIP-712)</option>
              <option value="QUEUED">QUEUED (En cola)</option>
              <option value="FAILED">FAILED (Error)</option>
            </select>
          </div>
        </div>

        {error && (
          <div role="alert" className="rounded-2xl bg-red-50 px-4 py-3 text-xs text-red-700">
            {error}
          </div>
        )}

        <div className="rounded-2xl bg-white p-5 sm:p-6">
          <h2 id="act-cap" className="visually-hidden">
            Tabla de eventos Arbitrum
          </h2>
          <div tabIndex={0} role="region" aria-labelledby="act-cap" className="table-wrapper">
            <table className="rex-table text-xs">
              <thead>
                <tr className="text-[#4a5d53] border-b border-[#111814]/10">
                  <th scope="col" className="py-2.5 pr-4">Servidor / SP</th>
                  <th scope="col" className="py-2.5 pr-4">Acción / Sujeto</th>
                  <th scope="col" className="py-2.5 pr-4">Valor</th>
                  <th scope="col" className="py-2.5 pr-4">Wallet SP</th>
                  <th scope="col" className="py-2.5 pr-4">Estado</th>
                  <th scope="col" className="py-2.5">Arbiscan</th>
                </tr>
              </thead>
              <tbody>
                {filtered.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-[#4a5d53]">
                      No hay eventos que coincidan con los filtros seleccionados.
                    </td>
                  </tr>
                ) : (
                  filtered.map((ev) => (
                    <tr key={ev.id} className="border-b border-[#111814]/5">
                      <th scope="row" className="py-3 pr-4 font-mono text-[#19724f]">
                        <Link href={`/dashboard/servers/${ev.server_slug}`} className="hover:underline">
                          {ev.server_slug}/{ev.device_slug}
                        </Link>
                      </th>
                      <td data-label="Acción" className="py-3 pr-4">
                        <div className="font-medium">
                          {ev.function_name ? `${ev.function_name}()` : (ev.sku ?? ev.event_type)}
                        </div>
                        <div className="text-[10px] font-mono text-[#4a5d53]">{ev.action}</div>
                      </td>
                      <td data-label="Valor" className="py-3 pr-4 font-mono">
                        {ev.amount_text} {ev.currency}
                      </td>
                      <td data-label="Wallet SP" className="py-3 pr-4 font-mono text-[#4a5d53]">
                        {ev.device_wallet.slice(0, 6)}...{ev.device_wallet.slice(-4)}
                      </td>
                      <td data-label="Estado" className="py-3 pr-4 font-mono">
                        <span>{ev.status}</span>
                        {ev.error_message && (
                          <div className="text-[10px] text-red-600 mt-0.5">{ev.error_message}</div>
                        )}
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
        </div>
      </div>
    </DashboardShell>
  );
}
