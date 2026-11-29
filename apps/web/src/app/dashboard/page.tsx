"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, Plus, Server } from "lucide-react";
import { DashboardShell } from "@/components/DashboardShell";
import { apiFetch } from "@/lib/api";

interface ServerRow {
  id: string;
  slug: string;
  name: string;
  device_count: number;
  online_count: number;
  created_at: string;
}

interface Overview {
  user: { username: string };
  programId: string;
  counts: {
    servers: number;
    devices: number;
    events: number;
    apiKeys: number;
  };
}

export default function DashboardServersPage() {
  const [overview, setOverview] = useState<Overview | null>(null);
  const [servers, setServers] = useState<ServerRow[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [name, setName] = useState("");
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
      setError(err instanceof Error ? err.message : "Error cargando servidores");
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
      <div className="space-y-8">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">Mis Servidores</h1>
            <p className="mt-1 text-sm text-[#4a5d53]">
              Crea un Servidor por cliente para aislar sus API Keys, Webhooks y Server Key. Dentro de cada servidor darás de alta sus microcontroladores con su wallet Solana única.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowForm((v) => !v)}
            className="inline-flex items-center gap-2 rounded-xl bg-[#111814] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#19724f] transition-colors cursor-pointer"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Crear Servidor
          </button>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="rounded-2xl bg-white p-5">
            <div className="text-xs text-[#4a5d53]">Servidores (Clientes)</div>
            <div className="mt-2 text-2xl font-semibold">{overview?.counts.servers ?? 0}</div>
          </div>
          <div className="rounded-2xl bg-white p-5">
            <div className="text-xs text-[#4a5d53]">Microcontroladores (Wallets)</div>
            <div className="mt-2 text-2xl font-semibold">{overview?.counts.devices ?? 0}</div>
          </div>
          <div className="rounded-2xl bg-white p-5">
            <div className="text-xs text-[#4a5d53]">Firmas RPC Totales</div>
            <div className="mt-2 text-2xl font-semibold">{overview?.counts.events ?? 0}</div>
          </div>
          <div className="rounded-2xl bg-white p-5">
            <div className="text-xs text-[#4a5d53]">API Keys Activas</div>
            <div className="mt-2 text-2xl font-semibold">{overview?.counts.apiKeys ?? 0}</div>
          </div>
        </div>

        {error && (
          <div role="alert" className="rounded-2xl bg-red-50 px-4 py-3 text-xs font-medium text-red-700">
            {error}
          </div>
        )}

        {showForm && (
          <form onSubmit={handleCreateServer} className="rounded-2xl bg-white p-6 space-y-4">
            <div>
              <h2 className="text-sm font-semibold">Nuevo Servidor (Cliente / Proyecto)</h2>
              <p className="text-xs text-[#4a5d53] mt-0.5">
                Creación gratuita (<span className="font-mono">0 SOL</span>). Aísla credenciales, webhooks y microcontroladores para este cliente.
              </p>
            </div>

            <div>
              <label htmlFor="srv-name" className="block text-xs font-medium text-[#4a5d53] mb-1">
                Nombre del servidor o cliente
              </label>
              <input
                id="srv-name"
                required
                placeholder="ej. Cafetería Centro"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full rounded-xl bg-[#f3f4f2] px-3.5 py-2.5 text-sm"
              />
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
                    placeholder="ej. cafeteria-centro"
                    value={slugOverride}
                    onChange={(e) => setSlugOverride(e.target.value)}
                    className="w-full rounded-xl bg-[#f3f4f2] px-3.5 py-2 font-mono text-xs"
                  />
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowForm(false)}
                className="rounded-xl px-4 py-2 text-xs font-medium text-[#4a5d53] hover:bg-[#f3f4f2] cursor-pointer"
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

        {servers.length === 0 ? (
          <div className="rounded-3xl bg-white p-12 text-center space-y-4">
            <Server className="h-8 w-8 text-[#2ca866] mx-auto" aria-hidden="true" />
            <div className="space-y-1">
              <h2 className="text-base font-semibold">No tienes servidores aún</h2>
              <p className="text-sm text-[#4a5d53]">
                Crea tu primer servidor (por ejemplo para tu primer cliente) y empieza a generar microcontroladores con su propia wallet en Solana.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowForm(true)}
              className="inline-flex items-center gap-2 rounded-xl bg-[#111814] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#19724f] cursor-pointer"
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
                className="rounded-2xl bg-white p-6 flex flex-col justify-between gap-4 hover:shadow-[0_10px_30px_rgba(17,24,20,0.06)] transition-shadow"
              >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h2 className="text-base font-semibold">{srv.name}</h2>
                      <div className="mt-0.5 font-mono text-xs text-[#19724f]">
                        {overview?.user.username}/{srv.slug}
                      </div>
                    </div>
                    <span className="rounded-full bg-[#d9efe2] px-2.5 py-1 text-[11px] font-medium text-[#19724f]">
                      {srv.device_count} SP(s) · {srv.online_count} online
                    </span>
                  </div>

                  <p className="text-xs text-[#4a5d53]">
                    Incluye Server Key compartible, API Keys, Webhooks y Eventos RPC aislados para este cliente.
                  </p>
                </div>

                <Link
                  href={`/dashboard/servers/${srv.slug}`}
                  className="inline-flex items-center justify-between rounded-xl bg-[#111814] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#19724f] transition-colors"
                >
                  <span>Entrar al Servidor (SPs, API Keys, Webhooks)</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
              </div>
            ))}
          </div>
        )}
      </div>
    </DashboardShell>
  );
}
