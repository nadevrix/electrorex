import type { Metadata } from "next";
import "@fontsource/plus-jakarta-sans/400.css";
import "@fontsource/plus-jakarta-sans/500.css";
import "@fontsource/plus-jakarta-sans/600.css";
import "@fontsource/plus-jakarta-sans/700.css";
import "@fontsource/jetbrains-mono/400.css";
import "@fontsource/jetbrains-mono/500.css";
import "@fontsource/jetbrains-mono/600.css";
import "./globals.css";

export const metadata: Metadata = {
  title: "Electrorex — Wallets EVM y Contratos en Arbitrum para Hardware",
  description:
    "Plataforma Open Source de Wallets EVM (0x...), datos inmutables y ejecución de Smart Contracts en Arbitrum para microcontroladores ESP8266, ESP32, Arduino y Raspberry Pi.",
  icons: {
    icon: "/assets/electrorex-emblem.png",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="es">
      <body className="min-h-screen antialiased selection:bg-[#d9efe2] selection:text-[#111814]">
        {children}
      </body>
    </html>
  );
}
