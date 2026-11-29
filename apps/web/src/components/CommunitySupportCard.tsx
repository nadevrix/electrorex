"use client";

import React, { useId } from "react";
import { ExternalLink, HeartHandshake, Server, Sparkles } from "lucide-react";
import { CopyButton } from "@/components/CopyButton";

const DEFAULT_DONATION_WALLET = "0xD2F6a66422f148B1a48408276D05DDDa603AaCFB";
const TESTNET_REGISTRY = "0xd5acc458ebce052339491ef8f4c86e41897a02e0";

interface Props {
  variant?: "full" | "compact";
}

/**
 * Transparent Testnet phase + community donations card.
 * Keeps all figures strictly factual (never displays fabricated donation totals).
 */
export function CommunitySupportCard({ variant = "full" }: Props) {
  const addressId = useId();
  const donationWallet =
    process.env.NEXT_PUBLIC_DONATION_WALLET?.trim() || DEFAULT_DONATION_WALLET;
  const arbiscanUrl = `https://arbiscan.io/address/${donationWallet}`;
  const sepoliaContractUrl = `https://sepolia.arbiscan.io/address/${TESTNET_REGISTRY}`;

  if (variant === "compact") {
    return (
      <section className="rounded-2xl bg-white p-5 sm:p-6 space-y-4 min-w-0">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <HeartHandshake className="h-5 w-5 text-[#2ca866] shrink-0 mt-0.5" aria-hidden="true" />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-semibold text-[#111814]">
                  Fase Abierta en Testnet · Apoya el Proyecto
                </h2>
                <span className="rounded-full bg-[#d9efe2] px-2.5 py-0.5 text-[10px] font-semibold text-[#19724f]">
                  Arbitrum Sepolia ($0.00)
                </span>
              </div>
              <p className="mt-1 text-xs text-[#4a5d53]">
                Pruebas ilimitadas en <span className="font-mono text-[#111814]">Arbitrum Sepolia</span>. Las donaciones financian el servidor Gateway 24/7 (<span className="font-mono">$7/mes</span>) y el futuro Relayer en Arbitrum One.
              </p>
            </div>
          </div>

          <a
            href={arbiscanUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#19724f] hover:underline shrink-0"
          >
            Ver en Arbiscan
            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
          </a>
        </div>

        <div className="rounded-xl bg-[#f3f4f2] p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 min-w-0">
          <div className="min-w-0">
            <div className="text-[11px] font-medium text-[#4a5d53]">
              Wallet comunitaria EVM (Arbitrum One · ETH / USDC / USDT)
            </div>
            <code
              id={addressId}
              className="mt-0.5 block font-mono text-xs font-semibold text-[#111814] break-all"
            >
              {donationWallet}
            </code>
          </div>
          <div className="shrink-0">
            <CopyButton
              text={donationWallet}
              targetId={addressId}
              label="Copiar dirección EVM"
            />
          </div>
        </div>
      </section>
    );
  }

  return (
    <div className="rounded-3xl bg-white p-6 sm:p-8 md:p-10 space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        <div className="lg:col-span-7 space-y-4 min-w-0">
          <div className="inline-flex items-center gap-2 rounded-full bg-[#d9efe2] px-3 py-1 text-xs font-semibold text-[#19724f]">
            <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            Lanzamiento Comunitario · Arbitrum Sepolia Testnet
          </div>

          <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight text-[#111814]">
            Gratis en Testnet hoy. Sostenido por la comunidad.
          </h2>

          <p className="text-sm sm:text-base text-[#4a5d53] leading-relaxed">
            Electrorex es <strong className="font-semibold text-[#111814]">Open Source</strong> y actualmente opera en{" "}
            <span className="font-mono font-medium text-[#111814]">Arbitrum Sepolia (421614)</span> para que cualquier desarrollador o electrónico pueda conectar sus placas con{" "}
            <span className="font-mono font-medium text-[#111814]">$0.00</span> mientras reunimos el presupuesto mínimo para pasar a{" "}
            <strong className="font-semibold text-[#111814]">Arbitrum One (Mainnet)</strong>.
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            <div className="rounded-2xl bg-[#f3f4f2] p-4 space-y-1">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#111814]">
                <Server className="h-4 w-4 text-[#2ca866] shrink-0" aria-hidden="true" />
                Meta 1: Gateway 24/7
              </div>
              <div className="font-mono text-sm font-semibold text-[#19724f]">$7 / mes</div>
              <p className="text-xs text-[#4a5d53]">
                Instancia Render Starter (<span className="font-mono">virginia</span>) para mantener WebSockets activos sin suspensión.
              </p>
            </div>

            <div className="rounded-2xl bg-[#f3f4f2] p-4 space-y-1">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#111814]">
                <HeartHandshake className="h-4 w-4 text-[#2ca866] shrink-0" aria-hidden="true" />
                Meta 2: Gas Relayer Mainnet
              </div>
              <div className="font-mono text-sm font-semibold text-[#19724f]">ETH en Arbitrum One</div>
              <p className="text-xs text-[#4a5d53]">
                Reserva inicial para desplegar{" "}
                <a
                  href={sepoliaContractUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="underline hover:text-[#111814]"
                >
                  ElectrorexRegistry
                </a>{" "}
                en mainnet y patrocinar gas a <span className="font-mono">0 ETH</span>.
              </p>
            </div>
          </div>
        </div>

        <div className="lg:col-span-5 rounded-2xl bg-[#f3f4f2] p-5 sm:p-6 space-y-4 min-w-0">
          <div className="space-y-1">
            <div className="text-xs font-semibold uppercase tracking-wider text-[#19724f]">
              Donaciones EVM Transparentes
            </div>
            <p className="text-xs text-[#4a5d53]">
              Envía <span className="font-mono font-medium text-[#111814]">ETH</span>,{" "}
              <span className="font-mono font-medium text-[#111814]">USDC</span> o{" "}
              <span className="font-mono font-medium text-[#111814]">USDT</span> por{" "}
              <strong className="text-[#111814]">Arbitrum One</strong> (también compatible con Base, Optimism y Ethereum).
            </p>
          </div>

          <div className="rounded-xl bg-white p-3.5 space-y-2 min-w-0">
            <div className="text-[11px] font-medium text-[#4a5d53]">
              Dirección pública oficial del proyecto
            </div>
            <code
              id={addressId}
              className="block font-mono text-xs sm:text-sm font-semibold text-[#111814] break-all"
            >
              {donationWallet}
            </code>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <CopyButton
              text={donationWallet}
              targetId={addressId}
              label="Copiar dirección EVM"
              className="bg-white border border-[#111814]/10 hover:bg-[#eaece8]"
            />

            <a
              href={arbiscanUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#19724f] hover:underline"
            >
              Auditar saldo en Arbiscan
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}
