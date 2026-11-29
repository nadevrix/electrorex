import React from "react";
import { SiteHeader } from "@/components/SiteHeader";
import { LibrarySelector } from "@/components/LibrarySelector";

export default function PublicSdkPage() {
  return (
    <div className="min-h-screen bg-[#f3f4f2] text-[#111814]">
      <SiteHeader />

      <main className="mx-auto max-w-5xl px-4 sm:px-6 py-10 space-y-8">
        <div className="rounded-3xl bg-white p-6 sm:p-8 space-y-2">
          <span className="inline-block rounded-full bg-[#d9efe2] px-3 py-1 text-xs font-semibold text-[#19724f]">
            Selector de Librerías por Plataforma
          </span>
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight">
            SDKs Oficiales para Hardware y Servidores
          </h1>
          <p className="text-sm text-[#4a5d53] max-w-2xl">
            Elige tu microcontrolador o servidor local, descarga su librería en{" "}
            <span className="font-mono">.zip</span>, rellena tus credenciales de Electrorex y copia el código listo para operar en Arbitrum con <span className="font-mono">0 ETH</span> en placa.
          </p>
        </div>

        <LibrarySelector />
      </main>
    </div>
  );
}
