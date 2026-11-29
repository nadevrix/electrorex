import React from "react";
import { DashboardShell } from "@/components/DashboardShell";
import { LibrarySelector } from "@/components/LibrarySelector";

export default function DashboardSdkPage() {
  return (
    <DashboardShell>
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Librerías y SDKs</h1>
          <p className="mt-1 text-sm text-[#4a5d53]">
            Selecciona tu entorno de hardware o servidor Linux para descargar la librería y personalizar tu código. También puedes abrirlo pre-rellenado dentro de cada Servidor.
          </p>
        </div>

        <LibrarySelector />
      </div>
    </DashboardShell>
  );
}
