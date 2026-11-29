import React from "react";
import Link from "next/link";
import { ArrowRight, Cpu, Download, KeyRound, Server, ShieldCheck } from "lucide-react";
import { SiteHeader } from "@/components/SiteHeader";
import { LiveTicker } from "@/components/LiveTicker";
import { CommunitySupportCard } from "@/components/CommunitySupportCard";

export default function HomePage() {
  return (
    <div className="min-h-screen flex flex-col justify-between bg-[#f3f4f2] text-[#111814]">
      <SiteHeader />

      <main className="flex-1">
        {/* Institutional Hero */}
        <section className="mx-auto max-w-6xl px-4 sm:px-6 pt-10 pb-14 md:pt-20 md:pb-20">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
            <div className="lg:col-span-6 space-y-6 min-w-0">
              <div className="inline-flex items-center gap-2 rounded-full bg-white px-3.5 py-1.5 text-xs font-semibold text-[#19724f]">
                Testnet Abierta · Arbitrum Sepolia · $0.00 por Wallet
              </div>

              <h1 className="text-4xl sm:text-5xl lg:text-6xl font-semibold tracking-tight leading-[1.04] text-[#111814]">
                Tu Hardware Conectado a Arbitrum
              </h1>

              <div className="space-y-3 max-w-xl">
                <p className="inline-block bg-white px-3 py-1.5 rounded-lg text-sm sm:text-base font-semibold text-[#111814]">
                  Cada microcontrolador con su propia wallet EVM (0x...) y 0 ETH en placa.
                </p>
                <p className="text-base sm:text-lg leading-relaxed text-[#4a5d53]">
                  Crea servidores aislados por cliente, conecta placas{" "}
                  <span className="font-mono font-medium text-[#111814]">ESP8266</span>,{" "}
                  <span className="font-mono font-medium text-[#111814]">ESP32</span>,{" "}
                  <span className="font-mono font-medium text-[#111814]">Arduino</span> o{" "}
                  <span className="font-mono font-medium text-[#111814]">Raspberry Pi</span>, y permite que tu electrónica descentralice datos y ejecute Smart Contracts en Arbitrum sin tocar Solidity en el chip.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-3 pt-2">
                <Link
                  href="/register"
                  className="inline-flex items-center gap-2 rounded-lg bg-[#111814] px-6 py-3.5 text-sm font-medium text-white hover:bg-[#19724f] transition-colors"
                >
                  Comenzar gratis
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
                <Link
                  href="/sdk"
                  className="inline-flex items-center gap-2 rounded-lg border border-[#111814]/15 bg-white px-5 py-3.5 text-sm font-medium text-[#111814] hover:bg-[#eaece8] transition-colors"
                >
                  <Download className="h-4 w-4 text-[#19724f]" aria-hidden="true" />
                  Librerías y SDKs
                </Link>
              </div>
            </div>

            <div className="lg:col-span-6 flex justify-center">
              <img
                src="/assets/asset-hero-electrorex.png"
                alt="Electrorex — Identidad criptográfica EVM para microcontroladores"
                width={1200}
                height={896}
                fetchPriority="high"
                className="w-full max-w-[520px] h-auto rounded-2xl object-contain"
              />
            </div>
          </div>
        </section>

        {/* Arquitectura en 3 pasos */}
        <section id="como-funciona" className="mx-auto max-w-6xl px-4 sm:px-6 py-10">
          <div className="rounded-3xl bg-white p-6 sm:p-8 md:p-12">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-center">
              <div className="lg:col-span-6">
                <img
                  src="/assets/asset-flow-hardware-arbitrum.png"
                  alt="Flujo desde microcontrolador hacia Gateway Electrorex y Arbitrum"
                  width={1376}
                  height={768}
                  loading="lazy"
                  className="w-full h-auto rounded-2xl"
                />
              </div>

              <div className="lg:col-span-6 space-y-6 min-w-0">
                <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight">
                  El puente limpio entre electrónica física y Web3
                </h2>
                <div className="space-y-4 text-sm text-[#4a5d53]">
                  <div className="flex items-start gap-3">
                    <Server className="h-5 w-5 text-[#2ca866] shrink-0 mt-0.5" aria-hidden="true" />
                    <div className="min-w-0">
                      <div className="font-semibold text-[#111814]">
                        1. Un Servidor aislado por cada cliente
                      </div>
                      <p className="mt-0.5">
                        Aísla API Keys, Webhooks, Server Key y contratos de Arbitrum por proyecto. Cada{" "}
                        <span className="font-mono text-[#111814]">SP</span> obtiene su dirección EVM{" "}
                        <span className="font-mono text-[#111814]">0x...</span> gratuita sin costo de renta.
                      </p>
                    </div>
                  </div>
                  <div className="flex items-start gap-3">
                    <Cpu className="h-5 w-5 text-[#2ca866] shrink-0 mt-0.5" aria-hidden="true" />
                    <div className="min-w-0">
                      <div className="font-semibold text-[#111814]">
                        2. Wi-Fi directo o puente cableado (HMAC o ECDSA en borde)
                      </div>
                      <p className="mt-0.5">
                        Las placas livianas (<span className="font-mono text-[#111814]">ESP8266</span> / Arduino) envían tramas mínimas; placas capaces (<span className="font-mono text-[#111814]">ESP32</span> / RPi) también pueden firmar EIP-712 directo en el chip. El Relayer cubre el gas.
                      </p>
                    </div>
                  </div>
                  <div className="flex items-start gap-3">
                    <KeyRound className="h-5 w-5 text-[#2ca866] shrink-0 mt-0.5" aria-hidden="true" />
                    <div className="min-w-0">
                      <div className="font-semibold text-[#111814]">
                        3. Datos inmutables, contratos propios y control remoto
                      </div>
                      <p className="mt-0.5">
                        Tu sistema web consulta cada Servidor por API REST, recibe Webhooks firmados y dispara órdenes <span className="font-mono text-[#111814]">CMD → ACK</span> hacia la máquina física.
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Casos de Uso */}
        <section id="casos" className="mx-auto max-w-6xl px-4 sm:px-6 py-10">
          <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight mb-8">
            Diseñado para electrónica en producción
          </h2>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <article className="rounded-3xl bg-white p-6 sm:p-7 flex flex-col sm:flex-row items-start gap-5">
              <img
                src="/assets/asset-case-vending-machine.png"
                alt="Máquina expendedora autónoma conectada a Arbitrum"
                width={1024}
                height={1024}
                loading="lazy"
                className="h-24 w-24 rounded-2xl object-cover shrink-0"
              />
              <div className="min-w-0">
                <h3 className="text-lg font-semibold">Máquinas Autónomas y Monederos Físicos</h3>
                <p className="mt-1.5 text-sm text-[#4a5d53]">
                  Cuando un monedero físico o dispensador registra una venta o pulso, el <span className="font-mono text-[#111814]">SP</span> lo ancla de forma inmutable en Arbitrum en tiempo real, evitando alteraciones de caja y notificando al ERP por Webhook.
                </p>
              </div>
            </article>

            <article className="rounded-3xl bg-white p-6 sm:p-7 flex flex-col sm:flex-row items-start gap-5">
              <img
                src="/assets/asset-case-industrial-node.png"
                alt="Nodo industrial IoT ejecutando contratos en Arbitrum"
                width={1024}
                height={1024}
                loading="lazy"
                className="h-24 w-24 rounded-2xl object-cover shrink-0"
              />
              <div className="min-w-0">
                <h3 className="text-lg font-semibold">Telemetría, Energía y Contratos RWA</h3>
                <p className="mt-1.5 text-sm text-[#4a5d53]">
                  Estaciones de campo, medidores eléctricos y sistemas de trazabilidad de activos conectan sus nodos a Arbitrum para certificar lecturas diarias o ejecutar funciones en sus propios Smart Contracts con <span className="font-mono text-[#111814]">0 ETH</span> en el chip.
                </p>
              </div>
            </article>
          </div>
        </section>

        {/* Lanzamiento Abierto en Testnet + Donaciones Comunitarias */}
        <section id="donaciones" className="mx-auto max-w-6xl px-4 sm:px-6 py-10">
          <CommunitySupportCard variant="full" />
        </section>
      </main>

      <footer className="mt-10">
        <LiveTicker />
        <div className="bg-[#111814] text-white/75 py-8 px-4 sm:px-6">
          <div className="mx-auto max-w-6xl flex flex-wrap items-center justify-between gap-4">
            <img
              src="/assets/electrorex-logo-dark.png"
              alt="Electrorex"
              width={140}
              height={40}
              loading="lazy"
              className="h-7 w-auto"
            />
            <div className="flex items-center gap-2 font-mono text-xs text-white/70">
              <ShieldCheck className="h-4 w-4 text-[#37ad6b] shrink-0" aria-hidden="true" />
              <span>Arbitrum Sepolia Activa · Roadmap Arbitrum One · Open Source EVM WaaS</span>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}
