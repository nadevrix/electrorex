"use client";

import React, { useEffect, useState } from "react";
import { GATEWAY_URL } from "@/lib/api";

interface TickerEvent {
  route: string;
  chain: string;
  action: string;
  eventType: string;
  sku: string | null;
  amountText?: string;
  currency?: string;
  status?: string;
  txShort: string | null;
}

const DEFAULT_ITEMS = [
  "ARBITRUM EVM · WALLETS 0x GRATIS ($0.00)",
  "0 ETH EN MICROCONTROLADORES (RELAYER)",
  "ESP8266 · ESP32 · ARDUINO · RASPBERRY PI",
  "APIS Y WEBHOOKS AISLADOS POR SERVIDOR",
  "RECORD_DATA + CALL_CONTRACT + CMD/ACK",
];

export function LiveTicker() {
  const [items, setItems] = useState<string[]>(DEFAULT_ITEMS);

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const res = await fetch(`${GATEWAY_URL}/v1/ticker`);
        if (!res.ok) return;
        const data = (await res.json()) as {
          chainName?: string;
          registryAddress?: string | null;
          devicesOnline?: number;
          devicesTotal?: number;
          recent?: TickerEvent[];
        };
        if (!active) return;

        const registryShort = data.registryAddress
          ? `${data.registryAddress.slice(0, 6)}...${data.registryAddress.slice(-4)}`
          : "EIP-712 LISTO";
        const next: string[] = [
          `${(data.chainName ?? "ARBITRUM SEPOLIA").toUpperCase()} · ${registryShort}`,
          `NODOS SP · ${data.devicesTotal ?? 0} REGISTRADOS (${data.devicesOnline ?? 0} ONLINE)`,
        ];

        if (data.recent && data.recent.length > 0) {
          for (const ev of data.recent) {
            const detail = ev.sku
              ? `${ev.sku} ${ev.amountText ?? ""} ${ev.currency ?? ""}`.trim()
              : ev.action;
            const txPart = ev.txShort ? `TX ${ev.txShort}` : (ev.status ?? "QUEUED");
            next.push(`${ev.route.toUpperCase()} · ${detail} · ${txPart}`);
          }
          setItems(next);
        } else {
          setItems([...next, ...DEFAULT_ITEMS.slice(1)]);
        }
      } catch {
        // Keep clean defaults when gateway is offline during build
      }
    };
    void load();
    const timer = setInterval(load, 10000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, []);

  const repeated = [...items, ...items];

  return (
    <div className="w-full overflow-hidden bg-[#37ad6b] text-[#091810] py-2.5">
      <div className="ticker-track font-mono text-xs font-semibold tracking-wide uppercase">
        {repeated.map((text, idx) => (
          <span key={idx} className="inline-flex items-center gap-6 px-6">
            <span>{text}</span>
            <span aria-hidden="true" className="opacity-40">
              •
            </span>
          </span>
        ))}
      </div>
    </div>
  );
}
