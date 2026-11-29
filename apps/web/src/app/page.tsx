import React from "react";
import Link from "next/link";
import { ArrowRight, Cpu, Download, KeyRound, Server, ShieldCheck } from "lucide-react";
import { SiteHeader } from "@/components/SiteHeader";
import { LiveTicker } from "@/components/LiveTicker";

export default function HomePage() {
  return (
    <div className="min-h-screen flex flex-col justify-between bg-[#f3f4f2] text-[#111814]">
      <SiteHeader />

      <main className="flex-1">
        {/* Institutional Hero */}
        <section className="mx-auto max-w-6xl px-6 pt-12 pb-14 md:pt-20 md:pb-20">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
            <div className="lg:col-span-6 space-y-6">
              <h1 className="text-5xl sm:text-6xl font-semibold tracking-tight leading-[1.03] text-[#111814]">
                Tu Hardware Firmando en Solana
              </h1>

              <div className="space-y-3 max-w-xl">
                <p className="inline-block bg-white px-3 py-1.5 text-base font-semibold text-[#111814]">
                  Cada microcontrolador con su propia wallet en el RPC.
                </p>
                <p className="text-base sm:text-lg leading-relaxed text-[#4a5d53]">
                  Crea servidores por cliente (API Keys y Webhooks aislados), registra tus placas <span className="font-mono font-medium text-[#111814]">ESP8266</span>, <span className="font-mono font-medium text-[#111814]">ESP32</span>, <span className="font-mono font-medium text-[#111814]">Arduino</span> o <span className="font-mono font-medium text-[#111814]">Raspberry Pi</span> con su wallet Solana propia y firma eventos en moneda libre sobre Devnet.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-3 pt-2">
                <Link
                  href="/register"
                  className="inline-flex items-center gap-2 rounded-lg bg-[#111814] px-6 py-3.5 text-sm font-medium text-white hover:bg-[#19724f] transition-colors"
                >
                  Comenzar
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
                alt="Electrorex — Identidad criptográfica para microcontroladores"
                width={1024}
                height={768}
                fetchPriority="high"
                className="w-full max-w-[520px] h-auto rounded-2xl object-contain"
              />
            </div>
          </div>
        </section>

        {/* Arquitectura en 3 pasos */}
        <section id="como-funciona" className="mx-auto max-w-6xl px-6 py-12">
          <div className="rounded-3xl bg-white p-8 md:p-12">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
              <div className="lg:col-span-6">
                <img
                  src="/assets/asset-flow-esp8266.png"
                  alt="Conexión desde microcontrolador ESP8266 hacia Solana"
                  width={1024}
                  height={576}
                  loading="lazy"
                  className="w-full h-auto rounded-2xl"
                />
              </div>

              <div className="lg:col-span-6 space-y-6">
                <h2 className="text-3xl font-semibold tracking-tight">
                  Infraestructura lista para electrónico y desarrollador
                </h2>
                <div className="space-y-4 text-sm text-[#4a5d53]">
                  <div className="flex items-start gap-3">
                    <Server className="h-5 w-5 text-[#2ca866] shrink-0 mt-0.5" aria-hidden="true" />
                    <div>
                      <div className="font-semibold text-[#111814]">1. Crea un Servidor por Cliente y sus Microcontroladores</div>
                      <p className="mt-0.5">
                        El Servidor aísla API Keys, Webhooks y Server Key de cada cliente. Adentro, cada microcontrolador (<span className="font-mono text-[#111814]">SP1</span>, <span className="font-mono text-[#111814]">SP2</span>) recibe su wallet Solana única.
                      </p>
                    </div>
                  </div>
                  <div className="flex items-start gap-3">
                    <Cpu className="h-5 w-5 text-[#2ca866] shrink-0 mt-0.5" aria-hidden="true" />
                    <div>
                      <div className="font-semibold text-[#111814]">2. Wi-Fi Directo o Puente Cableado USB/Serial</div>
                      <p className="mt-0.5">
                        Elige la librería para <span className="font-mono text-[#111814]">ESP8266</span>, <span className="font-mono text-[#111814]">ESP32</span>, <span className="font-mono text-[#111814]">Arduino Serial</span> o <span className="font-mono text-[#111814]">Raspberry Pi / Linux</span> e indica qué <span className="font-mono text-[#111814]">SP</span> firmó cada evento.
                      </p>
                    </div>
                  </div>
                  <div className="flex items-start gap-3">
                    <KeyRound className="h-5 w-5 text-[#2ca866] shrink-0 mt-0.5" aria-hidden="true" />
                    <div>
                      <div className="font-semibold text-[#111814]">3. Conecta el Software del Cliente con su API Key</div>
                      <p className="mt-0.5">
                        Cada cliente consulta únicamente los eventos RPC y webhooks de su Servidor para llevar inventario, facturación e historial inmutable.
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Casos de Uso */}
        <section id="casos" className="mx-auto max-w-6xl px-6 py-12">
          <h2 className="text-3xl font-semibold tracking-tight mb-8">
            Casos de uso reales
          </h2>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <article className="rounded-3xl bg-white p-7 flex items-start gap-5">
              <img
                src="/assets/asset-case-vending.png"
                alt="Máquina expendedora conectada a Electrorex"
                width={512}
                height={512}
                loading="lazy"
                className="h-24 w-24 rounded-2xl object-cover shrink-0"
              />
              <div>
                <h3 className="text-lg font-semibold">Expendedoras y Facturación Libre</h3>
                <p className="mt-1.5 text-sm text-[#4a5d53]">
                  Cuando el monedero físico detecta efectivo, el chip o puente envía el producto y moneda libre (ej. <span className="font-mono text-[#111814]">CocaCola · 2 Bs</span>) y queda firmado on-chain sin gastos extra de USDC.
                </p>
              </div>
            </article>

            <article className="rounded-3xl bg-white p-7 flex items-start gap-5">
              <img
                src="/assets/asset-case-cow.png"
                alt="Sensores de campo conectados a Solana"
                width={512}
                height={512}
                loading="lazy"
                className="h-24 w-24 rounded-2xl object-cover shrink-0"
              />
              <div>
                <h3 className="text-lg font-semibold">Telemetría, Ganadería y Robótica</h3>
                <p className="mt-1.5 text-sm text-[#4a5d53]">
                  Cada sensor o robot firma registros inmutables en Devnet con <span className="font-mono text-[#111814]">0 SOL</span> de saldo, dejando trazabilidad verificable accesible desde la API REST.
                </p>
              </div>
            </article>
          </div>
        </section>
      </main>

      <footer className="mt-10">
        <LiveTicker />
        <div className="bg-[#111814] text-white/75 py-8 px-6">
          <div className="mx-auto max-w-6xl flex flex-wrap items-center justify-between gap-4">
            <img
              src="/assets/electrorex-logo-dark.png"
              alt="Electrorex"
              width={140}
              height={40}
              loading="lazy"
              className="h-7 w-auto"
            />
            <div className="flex items-center gap-2 font-mono text-xs text-white/60">
              <ShieldCheck className="h-4 w-4 text-[#37ad6b]" aria-hidden="true" />
              Solana Devnet · 27ujw8mnSokksbNTHzNpViYdNw4BzFyS6zzzrT4D1mNv
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}
