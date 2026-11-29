"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  ArrowRight,
  Cpu,
  ExternalLink,
  KeyRound,
  Plus,
  RefreshCw,
  Trash2,
  Webhook,
} from "lucide-react";
import { CopyButton } from "@/components/CopyButton";
import { DashboardShell } from "@/components/DashboardShell";
import { LibrarySelector } from "@/components/LibrarySelector";
import { apiFetch, useGatewayDisplayUrl } from "@/lib/api";

interface DeviceItem {
  id: string;
  slug: string;
  name: string;
  route: string;
  chip_type: string;
  device_wallet: string;
  walletExplorerUrl: string;
  is_active: boolean;
  is_online: boolean;
  deviceSecret: string;
}

interface EventRow {
  id: string;
  event_id: string;
  route: string;
  device_slug: string;
  device_wallet: string;
  event_type: string;
  sku: string | null;
  amount_text: string;
  currency: string;
  tx_hash: string | null;
  explorer_url: string | null;
  created_at: string;
}

interface ApiKeyRow {
  id: string;
  name: string;
  key_prefix: string;
  revoked_at: string | null;
  created_at: string;
}

interface WebhookRow {
  id: string;
  url: string;
  is_active: boolean;
  created_at: string;
}

interface WebhookLogRow {
  id: string;
  route: string;
  event_type: string;
  status_code: number | null;
  ok: boolean;
  created_at: string;
}

interface ServerDetail {
  server: {
    id: string;
    slug: string;
    name: string;
    is_active: boolean;
  };
  routePrefix: string;
  serverKey: string;
  devices: DeviceItem[];
}

type ServerTab = "devices" | "libraries" | "events" | "api-keys" | "webhooks";

export default function ServerDetailPage() {
  const params = useParams<{ slug: string }>();
  const serverSlug = params.slug;

  const [tab, setTab] = useState<ServerTab>("devices");
  const [data, setData] = useState<ServerDetail | null>(null);
  const [events, setEvents] = useState<EventRow[]>([]);
  const [deviceFilter, setDeviceFilter] = useState("");
  const [apiKeys, setApiKeys] = useState<ApiKeyRow[]>([]);
  const [webhooks, setWebhooks] = useState<WebhookRow[]>([]);
  const [webhookLogs, setWebhookLogs] = useState<WebhookLogRow[]>([]);

  const [showAddDevice, setShowAddDevice] = useState(false);
  const [devName, setDevName] = useState("");
  const [devChip, setDevChip] = useState("ESP8266");
  const [devSlugOverride, setDevSlugOverride] = useState("");
  const [showDevAdvanced, setShowDevAdvanced] = useState(false);

  const [keyName, setKeyName] = useState("");
  const [newRawKey, setNewRawKey] = useState<string | null>(null);

  const [hookUrl, setHookUrl] = useState("");
  const [newHookSecret, setNewHookSecret] = useState<string | null>(null);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const displayGatewayUrl = useGatewayDisplayUrl();

  const loadAll = useCallback(async () => {
    try {
      const spQuery = deviceFilter ? `?device=${encodeURIComponent(deviceFilter)}` : "";
      const [srvRes, evRes, keyRes, hookRes] = await Promise.all([
        apiFetch<ServerDetail>(`/v1/servers/${serverSlug}`),
        apiFetch<{ events: EventRow[] }>(`/v1/servers/${serverSlug}/events${spQuery}`),
        apiFetch<{ apiKeys: ApiKeyRow[] }>(`/v1/servers/${serverSlug}/api-keys`),
        apiFetch<{ webhooks: WebhookRow[]; logs: WebhookLogRow[] }>(
          `/v1/servers/${serverSlug}/webhooks`
        ),
      ]);
      setData(srvRes);
      setEvents(evRes.events);
      setApiKeys(keyRes.apiKeys);
      setWebhooks(hookRes.webhooks);
      setWebhookLogs(hookRes.logs);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error cargando servidor");
    }
  }, [serverSlug, deviceFilter]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  async function handleCreateDevice(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await apiFetch(`/v1/servers/${serverSlug}/devices`, {
        method: "POST",
        body: JSON.stringify({
          name: devName,
          chipType: devChip,
          ...(devSlugOverride.trim() ? { slug: devSlugOverride.trim() } : {}),
        }),
      });
      setDevName("");
      setDevSlugOverride("");
      setShowDevAdvanced(false);
      setShowAddDevice(false);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error registrando microcontrolador");
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateApiKey(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNewRawKey(null);
    try {
      const res = await apiFetch<{ apiKey: string }>(`/v1/servers/${serverSlug}/api-keys`, {
        method: "POST",
        body: JSON.stringify({ name: keyName }),
      });
      setNewRawKey(res.apiKey);
      setKeyName("");
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo generar la API Key");
    } finally {
      setBusy(false);
    }
  }

  async function handleRevokeKey(id: string) {
    await apiFetch(`/v1/servers/${serverSlug}/api-keys/${id}`, { method: "DELETE" });
    await loadAll();
  }

  async function handleAddWebhook(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNewHookSecret(null);
    try {
      const res = await apiFetch<{ webhook: { secret: string } }>(
        `/v1/servers/${serverSlug}/webhooks`,
        {
          method: "POST",
          body: JSON.stringify({ url: hookUrl }),
        }
      );
      setNewHookSecret(res.webhook.secret);
      setHookUrl("");
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo registrar webhook");
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteWebhook(id: string) {
    await apiFetch(`/v1/servers/${serverSlug}/webhooks/${id}`, { method: "DELETE" });
    await loadAll();
  }

  const tabs: Array<{ id: ServerTab; label: string }> = [
    { id: "devices", label: "Microcontroladores (SP)" },
    { id: "libraries", label: "Librerías y Código" },
    { id: "events", label: "Eventos RPC" },
    { id: "api-keys", label: "API Keys" },
    { id: "webhooks", label: "Webhooks" },
  ];

  const firstDevice = data?.devices[0];

  return (
    <DashboardShell>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-xs text-[#4a5d53]">
              <Link href="/dashboard" className="hover:underline">
                Mis Servidores
              </Link>
              <span>/</span>
              <span className="font-mono text-[#111814]">{serverSlug}</span>
            </div>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight">
              {data?.server.name ?? serverSlug}
            </h1>
            {data && (
              <p className="mt-0.5 font-mono text-xs text-[#19724f]">
                Prefijo de ruta: {data.routePrefix}
              </p>
            )}
          </div>

          <button
            type="button"
            onClick={() => {
              setTab("devices");
              setShowAddDevice((v) => !v);
            }}
            className="inline-flex items-center gap-2 rounded-xl bg-[#111814] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#19724f] transition-colors cursor-pointer"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Crear Microcontrolador
          </button>
        </div>

        {/* Shared Server Key banner for Wi-Fi fleet or Linux/RPi bridge */}
        {data && (
          <div className="rounded-2xl bg-white p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="space-y-0.5">
              <div className="text-xs font-semibold text-[#111814]">
                Server Key compartida de este Servidor ({data.devices.length} SPs registrados)
              </div>
              <p className="text-xs text-[#4a5d53]">
                Puedes usar esta misma llave en todos los ESP8266/ESP32 o puentes Raspberry Pi de este cliente: cada uno indicará su <span className="font-mono">route</span> para firmar con su propia Wallet Solana.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 rounded-xl bg-[#f3f4f2] px-3.5 py-2.5 shrink-0">
              <code className="font-mono text-xs text-[#111814]">{data.serverKey}</code>
              <CopyButton text={data.serverKey} label="Copiar Server Key" />
            </div>
          </div>
        )}

        {error && (
          <div role="alert" className="rounded-2xl bg-red-50 px-4 py-3 text-xs font-medium text-red-700">
            {error}
          </div>
        )}

        <div role="tablist" aria-label="Secciones del servidor" className="rex-tablist">
          {tabs.map((t) => (
            <button
              key={t.id}
              id={`srv-tab-${t.id}`}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              onClick={() => setTab(t.id)}
              className="rex-tab"
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* PANEL 1: MICROCONTROLLERS (Each SP has its own unique Solana Wallet!) */}
        <div role="tabpanel" aria-labelledby="srv-tab-devices" hidden={tab !== "devices"}>
          <div className="space-y-5">
            {showAddDevice && (
              <form onSubmit={handleCreateDevice} className="rounded-2xl bg-white p-6 space-y-4">
                <div>
                  <h2 className="text-sm font-semibold">
                    Nuevo Microcontrolador en {data?.server.name ?? serverSlug}
                  </h2>
                  <p className="text-xs text-[#4a5d53] mt-0.5">
                    Generará automáticamente su propia <span className="font-medium text-[#111814]">Wallet / Public Key en Solana Devnet</span> y su cuenta PDA para firmar por separado en RPC.
                  </p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="sp-name" className="block text-xs font-medium text-[#4a5d53] mb-1">
                      Nombre del microcontrolador (SP)
                    </label>
                    <input
                      id="sp-name"
                      required
                      placeholder="ej. Expendedora Pasillo"
                      value={devName}
                      onChange={(e) => setDevName(e.target.value)}
                      className="w-full rounded-xl bg-[#f3f4f2] px-3.5 py-2.5 text-sm"
                    />
                  </div>
                  <div>
                    <label htmlFor="sp-chip" className="block text-xs font-medium text-[#4a5d53] mb-1">
                      Placa / Plataforma
                    </label>
                    <select
                      id="sp-chip"
                      value={devChip}
                      onChange={(e) => setDevChip(e.target.value)}
                      className="w-full rounded-xl bg-[#f3f4f2] px-3.5 py-2.5 text-sm"
                    >
                      <option value="ESP8266">ESP8266 (NodeMCU / Wemos)</option>
                      <option value="ESP32">ESP32</option>
                      <option value="ARDUINO">Arduino (USB-Serial vía Servidor local)</option>
                      <option value="RASPBERRY_PI">Raspberry Pi / Linux</option>
                    </select>
                  </div>
                </div>

                <div>
                  <button
                    type="button"
                    onClick={() => setShowDevAdvanced((v) => !v)}
                    className="text-xs font-medium text-[#4a5d53] hover:text-[#111814] underline cursor-pointer"
                  >
                    {showDevAdvanced ? "Ocultar opciones avanzadas" : "Opciones avanzadas (ID técnico en ruta)"}
                  </button>
                  {showDevAdvanced && (
                    <div className="mt-2 max-w-xs">
                      <label htmlFor="sp-slug" className="block text-xs text-[#4a5d53] mb-1">
                        ID técnico en ruta (opcional)
                      </label>
                      <input
                        id="sp-slug"
                        placeholder="ej. sp1"
                        value={devSlugOverride}
                        onChange={(e) => setDevSlugOverride(e.target.value)}
                        className="w-full rounded-xl bg-[#f3f4f2] px-3.5 py-2 font-mono text-xs"
                      />
                    </div>
                  )}
                </div>

                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowAddDevice(false)}
                    className="rounded-xl px-4 py-2 text-xs font-medium text-[#4a5d53] hover:bg-[#f3f4f2] cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={busy}
                    className="rounded-xl bg-[#37ad6b] px-5 py-2.5 text-xs font-semibold text-[#0b1810] hover:bg-[#2ca866] cursor-pointer disabled:opacity-60"
                  >
                    {busy ? "Generando Wallet en Devnet..." : "Crear y Generar Wallet Solana"}
                  </button>
                </div>
              </form>
            )}

            {!data || data.devices.length === 0 ? (
              <div className="rounded-3xl bg-white p-12 text-center space-y-4">
                <Cpu className="h-8 w-8 text-[#2ca866] mx-auto" aria-hidden="true" />
                <div className="space-y-1">
                  <h2 className="text-base font-semibold">Sin microcontroladores en este servidor</h2>
                  <p className="text-sm text-[#4a5d53]">
                    Crea tu primer SP (ESP8266, ESP32, Arduino o Raspberry Pi) para asignarle su Wallet Solana única.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowAddDevice(true)}
                  className="inline-flex items-center gap-2 rounded-xl bg-[#111814] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#19724f] cursor-pointer"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  Crear Microcontrolador
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                {data.devices.map((dev) => (
                  <div
                    key={dev.id}
                    className="rounded-2xl bg-white p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                  >
                    <div className="space-y-2 min-w-0">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <span className="text-base font-semibold">{dev.name}</span>
                        <span className="rounded-md bg-[#f3f4f2] px-2 py-0.5 font-mono text-[11px] text-[#4a5d53]">
                          {dev.chip_type}
                        </span>
                        <span className="font-mono text-xs text-[#19724f]">{dev.route}</span>
                        <span
                          className={`font-mono text-[11px] font-semibold ${
                            dev.is_online ? "text-[#2ca866]" : "text-[#4a5d53]"
                          }`}
                        >
                          {dev.is_online ? "● ONLINE" : "○ OFFLINE"}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 rounded-xl bg-[#f3f4f2] px-3 py-2 text-xs">
                        <span className="font-medium text-[#4a5d53]">Wallet Solana:</span>
                        <code className="font-mono text-[#111814] break-all">
                          {dev.device_wallet}
                        </code>
                        <CopyButton text={dev.device_wallet} label="" ariaLabel={`Copiar wallet de ${dev.name}`} />
                        <a
                          href={dev.walletExplorerUrl}
                          target="_blank"
                          rel="noreferrer"
                          aria-label={`Ver wallet de ${dev.name} en Explorer`}
                          className="text-[#19724f] hover:underline inline-flex items-center gap-1"
                        >
                          Explorer <ExternalLink className="h-3 w-3" aria-hidden="true" />
                        </a>
                      </div>
                    </div>

                    <Link
                      href={`/dashboard/devices/${dev.id}`}
                      className="inline-flex items-center gap-2 rounded-xl bg-[#111814] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#19724f] transition-colors shrink-0"
                    >
                      Bóveda, Código y Ajustes <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </Link>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* PANEL 2: LIBRARIES & CODE SELECTOR */}
        <div role="tabpanel" aria-labelledby="srv-tab-libraries" hidden={tab !== "libraries"}>
          {data && (
            <LibrarySelector
              key={`${data.routePrefix}-${firstDevice?.route ?? "none"}`}
              defaultRoute={firstDevice?.route ?? `${data.routePrefix}/sp1`}
              defaultServerRoute={data.routePrefix}
              defaultDeviceSecret={firstDevice?.deviceSecret ?? "sec_live_CREA_UN_SP_PRIMERO"}
              defaultServerKey={data.serverKey}
              defaultServerSlug={data.server.slug}
            />
          )}
        </div>

        {/* PANEL 3: SCOPED RPC EVENTS (Shows each SP's individual Solana wallet!) */}
        <div role="tabpanel" aria-labelledby="srv-tab-events" hidden={tab !== "events"}>
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <label htmlFor="ev-sp-filter" className="text-xs font-medium text-[#4a5d53]">
                  Filtrar por chip:
                </label>
                <select
                  id="ev-sp-filter"
                  value={deviceFilter}
                  onChange={(e) => setDeviceFilter(e.target.value)}
                  className="rounded-xl bg-white px-3 py-2 text-xs"
                >
                  <option value="">Todos los microcontroladores</option>
                  {data?.devices.map((d) => (
                    <option key={d.id} value={d.slug}>
                      {d.name} ({d.slug})
                    </option>
                  ))}
                </select>
              </div>
              <button
                type="button"
                onClick={() => void loadAll()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-white px-3.5 py-2 text-xs font-semibold hover:bg-[#eaece8] cursor-pointer"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                Actualizar
              </button>
            </div>

            <div className="rounded-2xl bg-white p-6">
              <h2 id="srv-ev-caption" className="visually-hidden">
                Eventos RPC del servidor {serverSlug}
              </h2>
              <div tabIndex={0} role="region" aria-labelledby="srv-ev-caption" className="table-wrapper">
                <table className="rex-table text-xs">
                  <thead>
                    <tr className="text-[#4a5d53] border-b border-[#111814]/10">
                      <th scope="col" className="py-2.5 pr-4">SP</th>
                      <th scope="col" className="py-2.5 pr-4">Concepto / Ítem</th>
                      <th scope="col" className="py-2.5 pr-4">Monto y Moneda</th>
                      <th scope="col" className="py-2.5 pr-4">Wallet del SP</th>
                      <th scope="col" className="py-2.5">Solana Explorer</th>
                    </tr>
                  </thead>
                  <tbody>
                    {events.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="py-10 text-center text-[#4a5d53]">
                          Aún no hay eventos firmados en este servidor.
                        </td>
                      </tr>
                    ) : (
                      events.map((ev) => (
                        <tr key={ev.id} className="border-b border-[#111814]/5">
                          <th scope="row" className="py-3 pr-4 font-mono text-[#19724f]">
                            {ev.device_slug}
                          </th>
                          <td data-label="Concepto" className="py-3 pr-4 font-medium">
                            {ev.sku ?? ev.event_type}
                          </td>
                          <td data-label="Monto" className="py-3 pr-4 font-mono">
                            {ev.amount_text} {ev.currency}
                          </td>
                          <td data-label="Wallet SP" className="py-3 pr-4 font-mono text-[#4a5d53]">
                            {ev.device_wallet?.slice(0, 6)}...{ev.device_wallet?.slice(-6)}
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
                                {ev.tx_hash.slice(0, 8)}...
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
        </div>

        {/* PANEL 4: SCOPED API KEYS PER SERVER */}
        <div role="tabpanel" aria-labelledby="srv-tab-api-keys" hidden={tab !== "api-keys"}>
          <div className="space-y-5">
            <div className="rounded-2xl bg-white p-6 space-y-3">
              <div>
                <h2 className="text-sm font-semibold">
                  API Keys exclusivas de {data?.server.name ?? serverSlug}
                </h2>
                <p className="text-xs text-[#4a5d53] mt-0.5">
                  Las llaves generadas aquí solo leen las wallets y eventos de los microcontroladores de este servidor. Entrégale una distinta a cada cliente.
                </p>
              </div>
              <form onSubmit={handleCreateApiKey} className="flex flex-col sm:flex-row gap-3">
                <input
                  required
                  placeholder="Nombre del sistema cliente (ej. Software Cafetería)"
                  value={keyName}
                  onChange={(e) => setKeyName(e.target.value)}
                  className="flex-1 rounded-xl bg-[#f3f4f2] px-4 py-2.5 text-sm"
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#111814] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#19724f] cursor-pointer"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  Generar API Key
                </button>
              </form>
            </div>

            {newRawKey && (
              <div className="rounded-2xl bg-[#d9efe2] p-5 space-y-2">
                <div className="text-xs font-semibold text-[#19724f]">
                  Copia tu API Key ahora — solo se muestra completa una vez:
                </div>
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-white px-4 py-3">
                  <code className="font-mono text-xs text-[#111814] break-all">{newRawKey}</code>
                  <CopyButton text={newRawKey} label="Copiar API Key" />
                </div>
              </div>
            )}

            <div className="rounded-2xl bg-white p-6">
              <h3 id="srv-keys-cap" className="text-sm font-semibold mb-4">
                Llaves activas en este servidor
              </h3>
              <div tabIndex={0} role="region" aria-labelledby="srv-keys-cap" className="table-wrapper">
                <table className="rex-table text-xs">
                  <thead>
                    <tr className="text-[#4a5d53] border-b border-[#111814]/10">
                      <th scope="col" className="py-2.5 pr-4">Nombre</th>
                      <th scope="col" className="py-2.5 pr-4">Prefijo</th>
                      <th scope="col" className="py-2.5 pr-4">Estado</th>
                      <th scope="col" className="py-2.5">Acción</th>
                    </tr>
                  </thead>
                  <tbody>
                    {apiKeys.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="py-8 text-center text-[#4a5d53]">
                          <KeyRound className="h-5 w-5 mx-auto mb-2 text-[#2ca866]" aria-hidden="true" />
                          Sin API Keys para este servidor aún.
                        </td>
                      </tr>
                    ) : (
                      apiKeys.map((k) => (
                        <tr key={k.id} className="border-b border-[#111814]/5">
                          <th scope="row" className="py-3 pr-4 font-medium">{k.name}</th>
                          <td data-label="Prefijo" className="py-3 pr-4 font-mono text-[#4a5d53]">
                            {k.key_prefix}
                          </td>
                          <td data-label="Estado" className="py-3 pr-4 font-mono">
                            {k.revoked_at ? (
                              <span className="text-red-600">Revocada</span>
                            ) : (
                              <span className="text-[#19724f]">Activa</span>
                            )}
                          </td>
                          <td data-label="Acción" className="py-3">
                            {!k.revoked_at && (
                              <button
                                type="button"
                                onClick={() => void handleRevokeKey(k.id)}
                                className="inline-flex items-center gap-1 text-red-600 hover:underline cursor-pointer"
                              >
                                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                                Revocar
                              </button>
                            )}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="rounded-2xl bg-[#111814] p-5 space-y-2">
              <div className="text-xs font-medium text-[#d9efe2]">
                Consumo REST aislado a este servidor (devuelve cada SP y su device_wallet)
              </div>
              <pre className="overflow-x-auto font-mono text-xs text-[#d9efe2]">
{`curl -H "Authorization: Bearer erx_live_TU_API_KEY" \\
  "${displayGatewayUrl}/v1/servers/${serverSlug}/events"`}
              </pre>
            </div>
          </div>
        </div>

        {/* PANEL 5: SCOPED WEBHOOKS PER SERVER */}
        <div role="tabpanel" aria-labelledby="srv-tab-webhooks" hidden={tab !== "webhooks"}>
          <div className="space-y-5">
            <div className="rounded-2xl bg-white p-6 space-y-3">
              <div>
                <h2 className="text-sm font-semibold">
                  Webhooks exclusivos de {data?.server.name ?? serverSlug}
                </h2>
                <p className="text-xs text-[#4a5d53] mt-0.5">
                  Solo los microcontroladores de este servidor enviarán notificaciones POST firmadas (`X-Electrorex-Signature`) a estas URLs.
                </p>
              </div>
              <form onSubmit={handleAddWebhook} className="flex flex-col sm:flex-row gap-3">
                <input
                  required
                  type="url"
                  placeholder="https://cliente.com/api/electrorex-webhook"
                  value={hookUrl}
                  onChange={(e) => setHookUrl(e.target.value)}
                  className="flex-1 rounded-xl bg-[#f3f4f2] px-4 py-2.5 font-mono text-xs"
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#111814] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#19724f] cursor-pointer"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  Agregar Webhook
                </button>
              </form>
            </div>

            {newHookSecret && (
              <div className="rounded-2xl bg-[#d9efe2] p-5 space-y-1.5">
                <div className="text-xs font-semibold text-[#19724f]">
                  Secreto HMAC del Webhook (guárdalo en tu backend):
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <code className="font-mono text-xs text-[#111814]">{newHookSecret}</code>
                  <CopyButton text={newHookSecret} label="Copiar Secreto" />
                </div>
              </div>
            )}

            <div className="rounded-2xl bg-white p-6 space-y-3">
              <h3 className="text-sm font-semibold">Endpoints de este servidor</h3>
              {webhooks.length === 0 ? (
                <div className="py-6 text-center text-xs text-[#4a5d53]">
                  <Webhook className="h-5 w-5 mx-auto mb-2 text-[#2ca866]" aria-hidden="true" />
                  Sin webhooks configurados para este servidor.
                </div>
              ) : (
                <div className="space-y-2">
                  {webhooks.map((w) => (
                    <div
                      key={w.id}
                      className="flex items-center justify-between gap-3 rounded-xl bg-[#f3f4f2] px-4 py-3 text-xs"
                    >
                      <span className="font-mono break-all">{w.url}</span>
                      <button
                        type="button"
                        onClick={() => void handleDeleteWebhook(w.id)}
                        className="text-red-600 hover:underline inline-flex items-center gap-1 cursor-pointer shrink-0"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" /> Eliminar
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-2xl bg-white p-6 space-y-3">
              <h3 className="text-sm font-semibold">Entregas recientes</h3>
              {webhookLogs.length === 0 ? (
                <p className="text-xs text-[#4a5d53]">Sin entregas todavía.</p>
              ) : (
                <div className="space-y-2">
                  {webhookLogs.map((l) => (
                    <div
                      key={l.id}
                      className="flex items-center justify-between text-xs border-b border-[#111814]/5 pb-2"
                    >
                      <span className="font-mono">{l.route} · {l.event_type}</span>
                      <span className={l.ok ? "text-[#19724f] font-mono" : "text-red-600 font-mono"}>
                        {l.ok ? `OK (${l.status_code})` : `ERROR (${l.status_code ?? "TIMEOUT"})`}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </DashboardShell>
  );
}
