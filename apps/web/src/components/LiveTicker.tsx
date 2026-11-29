"use client";

import React, { useEffect, useState } from "react";
import { GATEWAY_URL } from "@/lib/api";

interface TickerEvent {
  route: string;
  eventType: string;
  sku: string | null;
  amountText?: string;
  currency?: string;
  txShort: string | null;
}

const DEFAULT_ITEMS = [
  "SOLANA DEVNET · 27ujw8...D1mNv",
  "WALLET ÚNICA POR MICROCONTROLADOR (SP)",
  "APIS Y WEBHOOKS AISLADOS POR SERVIDOR",
  "0 SOL EN HARDWARE (FEE PAYER)",
  "ESP8266 · ESP32 · ARDUINO · RASPBERRY PI · LINUX",
  "FACTURACIÓN LIBRE (BS / USD / SOL)",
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
          programId?: string;
          devicesOnline?: number;
          devicesTotal?: number;
          recent?: TickerEvent[];
        };
        if (!active) return;

        const next: string[] = [
          `SOLANA DEVNET · ${data.programId?.slice(0, 6)}...${data.programId?.slice(-4)}`,
          `NODOS REGISTRADOS · ${data.devicesTotal ?? 0} (${data.devicesOnline ?? 0} ONLINE)`,
        ];
        if (data.recent && data.recent.length > 0) {
          for (const ev of data.recent) {
            const detail = ev.sku
              ? `${ev.sku} ${ev.amountText ?? ""} ${ev.currency ?? ""}`.trim()
              : ev.eventType;
            next.push(
              `${ev.route.toUpperCase()} · ${detail} · TX ${ev.txShort ?? "DEVNET"}`
            );
          }
          setItems(next);
        } else {
          setItems([...next, ...DEFAULT_ITEMS.slice(1)]);
        }
      } catch {
        // Keep clean defaults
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
