"use client";

import React, { useState } from "react";
import { Download } from "lucide-react";
import { CopyButton } from "@/components/CopyButton";
import { GATEWAY_URL, useGatewayDisplayUrl } from "@/lib/api";

export type TargetPlatform = "esp8266" | "esp32" | "arduino-serial" | "raspberry" | "linux";

interface LibrarySelectorProps {
  defaultRoute?: string;
  defaultServerRoute?: string;
  defaultDeviceSecret?: string;
  defaultServerKey?: string;
  defaultServerSlug?: string;
  defaultApiKey?: string;
}

const TARGETS: Array<{
  id: TargetPlatform;
  label: string;
  subtitle: string;
  zipPath: string;
  zipLabel: string;
  installHint: string;
}> = [
  {
    id: "esp8266",
    label: "ESP8266 (Wi-Fi)",
    subtitle: "Arduino IDE / PlatformIO · Wi-Fi directo · 0 ETH en placa",
    zipPath: "/v1/sdk/esp8266.zip",
    zipLabel: "Descargar Electrorex-ESP8266.zip",
    installHint:
      "Arduino IDE → Programa → Incluir librería → Añadir biblioteca .ZIP. Usa la Server Key compartida del cliente o el Device Secret individual del SP.",
  },
  {
    id: "esp32",
    label: "ESP32 (Wi-Fi)",
    subtitle: "Arduino IDE / PlatformIO · Wi-Fi directo · Custodial HMAC o ECDSA",
    zipPath: "/v1/sdk/esp32.zip",
    zipLabel: "Descargar Electrorex-ESP32.zip",
    installHint:
      "Arduino IDE → Programa → Incluir librería → Añadir biblioteca .ZIP. Electrorex resuelve el SP exacto por su ruta para firmar en Arbitrum con su wallet 0x...",
  },
  {
    id: "arduino-serial",
    label: "Arduino / Cable USB",
    subtitle: "Sin Wi-Fi propio · USB/Serial hacia Raspberry Pi o PC Linux",
    zipPath: "/v1/sdk/esp8266.zip",
    zipLabel: "Descargar Electrorex-Arduino.zip",
    installHint:
      "Arduino envía tramas ligeras por USB-Serial al puente local indicando su ruta de SP para que firme su propia Wallet EVM en Arbitrum.",
  },
  {
    id: "raspberry",
    label: "Raspberry Pi (Python)",
    subtitle: "Python 3 · Puente USB-Serial o sensores GPIO hacia Arbitrum",
    zipPath: "/v1/sdk/raspberry-python.zip",
    zipLabel: "Descargar Electrorex-Raspberry-Python.zip",
    installHint:
      "Descomprime y usa electrorex.py (stdlib puro para HTTP) o raspberry_bridge_usb.py (pip install pyserial).",
  },
  {
    id: "linux",
    label: "Servidor Linux (Node.js)",
    subtitle: "TypeScript / JS · Puente Serial + Query API + Webhooks + CALL_CONTRACT",
    zipPath: "/v1/sdk/linux-node.zip",
    zipLabel: "Descargar Electrorex-Linux-Node.zip",
    installHint:
      "Descomprime e instala dependencias para puentear placas USB o integrar las APIs y Webhooks de Arbitrum en tu sistema web.",
  },
];

export function LibrarySelector({
  defaultRoute = "tu_usuario/tu_servidor/sp1",
  defaultServerRoute = "tu_usuario/tu_servidor",
  defaultDeviceSecret = "sec_live_TU_DEVICE_SECRET",
  defaultServerKey = "srv_live_TU_SERVER_KEY",
  defaultServerSlug = "tu_servidor",
  defaultApiKey = "erx_live_TU_API_KEY_DEL_SERVIDOR",
}: LibrarySelectorProps) {
  const [selected, setSelected] = useState<TargetPlatform>("esp8266");
  const [wifiAuthMode, setWifiAuthMode] = useState<"server" | "device">("server");
  const [route, setRoute] = useState(defaultRoute);
  const [serverRoute] = useState(defaultServerRoute);
  const [deviceSecret, setDeviceSecret] = useState(defaultDeviceSecret);
  const [serverKey, setServerKey] = useState(defaultServerKey);
  const [apiKey, setApiKey] = useState(defaultApiKey);
  const [subject, setSubject] = useState("slot-1");
  const [amount, setAmount] = useState("5.00");
  const [unit, setUnit] = useState("BOB");
  const displayGatewayUrl = useGatewayDisplayUrl();

  const meta = TARGETS.find((t) => t.id === selected) ?? TARGETS[0];

  function buildCode(): string {
    if (selected === "esp8266" || selected === "esp32") {
      const wifiInclude =
        selected === "esp32" ? "#include <WiFi.h>" : "#include <ESP8266WiFi.h>";
      const activeSecret = wifiAuthMode === "server" ? serverKey : deviceSecret;
      const secretComment =
        wifiAuthMode === "server"
          ? "// Usa la Server Key compartida del cliente + la ruta única de este SP:"
          : "// Usa el Device Secret exclusivo de este SP:";

      return `${wifiInclude}
#include <Electrorex.h>

const char* WIFI_SSID = "TU_WIFI";
const char* WIFI_PASS = "TU_PASSWORD";

const char* GATEWAY_URL = "${displayGatewayUrl}";
const char* DEVICE_ROUTE = "${route}";
${secretComment}
const char* AUTH_SECRET = "${activeSecret}";

ElectrorexDevice rex(GATEWAY_URL);

void setup() {
  Serial.begin(115200);
  WiFi.begin(WIFI_SSID, WIFI_PASS);
  while (WiFi.status() != WL_CONNECTED) delay(300);

  rex.begin(DEVICE_ROUTE, AUTH_SECRET);
}

void loop() {
  rex.loop();
  // Ancla evento en Arbitrum con la Wallet EVM 0x... de ESTE nodo (${route}):
  // RexResult res = rex.recordSale("${subject}", "${amount}", "${unit}", "{\\"source\\":\\"sensor_pulso\\"}");
}`;
    }

    if (selected === "arduino-serial") {
      return `#include <Electrorex.h>

// Modo cableado USB/Serial: conectado a Raspberry Pi o servidor Linux local
const char* DEVICE_ROUTE = "${route}";
const char* DEVICE_SECRET = "${deviceSecret}";

ElectrorexDevice rex;

void setup() {
  Serial.begin(115200);
  rex.beginSerial(Serial, DEVICE_ROUTE, DEVICE_SECRET);
}

void loop() {
  rex.loop();
  // Envía el registro por USB hacia tu puente local para firmar en Arbitrum:
  // rex.recordSale("${subject}", "${amount}", "${unit}", "{\\"via\\":\\"USB_SERIAL\\"}");
}`;
    }

    if (selected === "raspberry") {
      return `from electrorex import ElectrorexClient

# Raspberry Pi / Linux recibiendo de Arduinos por USB o sensores GPIO.
# La Server Key del Servidor distingue cada SP por su 'route' y firma en Arbitrum (202 ACCEPTED):
hw = ElectrorexClient(base_url="${displayGatewayUrl}", hw_secret="${serverKey}")

res = hw.record_sale(
    route="${route}",
    item_code="${subject}",
    amount="${amount}",
    currency="${unit}",
    data={"origen": "raspberry_puente"}
)
print("Wallet EVM del SP:", res["device_wallet"])
print("Estado cola / Arbiscan:", res["status"], res.get("tx_hash"))

# Consultar eventos confirmados en Arbitrum de este Servidor con tu API Key:
api = ElectrorexClient(base_url="${displayGatewayUrl}", api_key="${apiKey}")
print(api.get_server_events("${defaultServerSlug}"))`;
    }

    return `// Puente Linux + Llamada a Contrato Propio en Arbitrum (Node.js)
// 1. Registra evento físico desde un SP -> respuesta rápida 202 QUEUED y confirmación async en Arbitrum:
const evRes = await fetch("${displayGatewayUrl}/v1/hw/events", {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    "X-Electrorex-Route": "${route}",
    "X-Electrorex-Secret": "${serverKey}"
  },
  body: JSON.stringify({
    kind: "CASH_SALE",
    subject: "${subject}",
    value: "${amount}",
    unit: "${unit}",
    data: { origen: "linux_bridge", servidor: "${serverRoute}" }
  })
});
console.log(await evRes.json());

// 2. Opcional: ejecutar un Smart Contract propio registrado en el Servidor (CALL_CONTRACT):
// POST ${displayGatewayUrl}/v1/hw/intents

// 3. Consultar eventos e identidades de ESTE Servidor desde tu backend cliente:
const eventsRes = await fetch("${displayGatewayUrl}/v1/servers/${defaultServerSlug}/events", {
  headers: { Authorization: "Bearer ${apiKey}" }
});
console.log(await eventsRes.json());`;
  }

  const code = buildCode();

  return (
    <div className="space-y-5 min-w-0">
      <div
        role="tablist"
        aria-label="Seleccionar librería por plataforma"
        className="rex-tablist"
      >
        {TARGETS.map((t) => {
          const isSelected = t.id === selected;
          return (
            <button
              key={t.id}
              id={`lib-tab-${t.id}`}
              type="button"
              role="tab"
              aria-selected={isSelected}
              onClick={() => setSelected(t.id)}
              className="rex-tab"
            >
              {t.label}
            </button>
          );
        })}
      </div>

      <div className="rounded-2xl bg-white p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="text-sm font-semibold text-[#111814]">{meta.label}</div>
          <div className="text-xs text-[#4a5d53] mt-0.5">{meta.subtitle}</div>
          <p className="text-xs text-[#4a5d53] mt-1">{meta.installHint}</p>
        </div>
        <a
          href={`${GATEWAY_URL}${meta.zipPath}`}
          className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#37ad6b] px-4 py-2.5 text-xs font-semibold text-[#0b1810] hover:bg-[#2ca866] transition-colors shrink-0"
        >
          <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{meta.zipLabel}</span>
        </a>
      </div>

      {(selected === "esp8266" || selected === "esp32") && (
        <div className="rounded-2xl bg-white p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
          <span className="font-medium text-[#4a5d53]">
            Credencial en el chip Wi-Fi:
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setWifiAuthMode("server")}
              className={`rounded-lg px-3 py-2 font-medium cursor-pointer ${
                wifiAuthMode === "server"
                  ? "bg-[#111814] text-white"
                  : "bg-[#f3f4f2] text-[#4a5d53]"
              }`}
            >
              Server Key compartida
            </button>
            <button
              type="button"
              onClick={() => setWifiAuthMode("device")}
              className={`rounded-lg px-3 py-2 font-medium cursor-pointer ${
                wifiAuthMode === "device"
                  ? "bg-[#111814] text-white"
                  : "bg-[#f3f4f2] text-[#4a5d53]"
              }`}
            >
              Device Secret del SP
            </button>
          </div>
        </div>
      )}

      <div className="rounded-2xl bg-white p-5 grid grid-cols-1 md:grid-cols-3 gap-3">
        <div className="min-w-0">
          <label htmlFor="lib-route" className="block text-[11px] font-medium text-[#4a5d53] mb-1">
            Ruta del SP (org/servidor/sp)
          </label>
          <input
            id="lib-route"
            value={route}
            onChange={(e) => setRoute(e.target.value)}
            className="w-full rounded-xl bg-[#f3f4f2] px-3 py-2 font-mono text-xs"
          />
        </div>

        {((selected === "esp8266" || selected === "esp32") && wifiAuthMode === "device") ||
        selected === "arduino-serial" ? (
          <div className="min-w-0">
            <label htmlFor="lib-sec" className="block text-[11px] font-medium text-[#4a5d53] mb-1">
              Device Secret del SP (sec_live_...)
            </label>
            <input
              id="lib-sec"
              value={deviceSecret}
              onChange={(e) => setDeviceSecret(e.target.value)}
              className="w-full rounded-xl bg-[#f3f4f2] px-3 py-2 font-mono text-xs"
            />
          </div>
        ) : (
          <div className="min-w-0">
            <label htmlFor="lib-srvkey" className="block text-[11px] font-medium text-[#4a5d53] mb-1">
              Server Key del Servidor (srv_live_...)
            </label>
            <input
              id="lib-srvkey"
              value={serverKey}
              onChange={(e) => setServerKey(e.target.value)}
              className="w-full rounded-xl bg-[#f3f4f2] px-3 py-2 font-mono text-xs"
            />
          </div>
        )}

        <div className="min-w-0">
          <label htmlFor="lib-apikey" className="block text-[11px] font-medium text-[#4a5d53] mb-1">
            API Key del Servidor (backend cliente)
          </label>
          <input
            id="lib-apikey"
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
            className="w-full rounded-xl bg-[#f3f4f2] px-3 py-2 font-mono text-xs"
          />
        </div>

        <div className="min-w-0">
          <label htmlFor="lib-item" className="block text-[11px] font-medium text-[#4a5d53] mb-1">
            Sujeto / Evento físico
          </label>
          <input
            id="lib-item"
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            className="w-full rounded-xl bg-[#f3f4f2] px-3 py-2 text-xs"
          />
        </div>

        <div className="min-w-0">
          <label htmlFor="lib-amt" className="block text-[11px] font-medium text-[#4a5d53] mb-1">
            Valor numérico
          </label>
          <input
            id="lib-amt"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            className="w-full rounded-xl bg-[#f3f4f2] px-3 py-2 font-mono text-xs"
          />
        </div>

        <div className="min-w-0">
          <label htmlFor="lib-cur" className="block text-[11px] font-medium text-[#4a5d53] mb-1">
            Unidad / Moneda (ej. BOB, USD, kWh)
          </label>
          <input
            id="lib-cur"
            value={unit}
            onChange={(e) => setUnit(e.target.value)}
            className="w-full rounded-xl bg-[#f3f4f2] px-3 py-2 text-xs"
          />
        </div>
      </div>

      <div
        role="tabpanel"
        aria-labelledby={`lib-tab-${selected}`}
        className="rounded-2xl bg-[#111814] p-4 sm:p-5 space-y-3 min-w-0"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-medium text-[#d9efe2]">
            Código listo para {meta.label}
          </span>
          <CopyButton text={code} label="Copiar código" ariaLabel={`Copiar código para ${meta.label}`} />
        </div>
        <pre
          tabIndex={0}
          className="overflow-x-auto max-w-full rounded-xl bg-black/40 p-4 font-mono text-xs leading-relaxed text-[#d9efe2]"
        >
          <code>{code}</code>
        </pre>
      </div>
    </div>
  );
}
