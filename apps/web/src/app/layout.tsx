import type { Metadata } from "next";
import { Plus_Jakarta_Sans, JetBrains_Mono } from "next/font/google";
import "./globals.css";

const jakarta = Plus_Jakarta_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-sans",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-mono",
});

export const metadata: Metadata = {
  title: "Electrorex — Wallets Solana y Facturación Web3 para Hardware",
  description:
    "Plataforma de wallets, APIs y facturación Web3 en Solana para microcontroladores ESP8266 y flotas físicas.",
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
    <html lang="es" className={`${jakarta.variable} ${jetbrainsMono.variable}`}>
      <body className="min-h-screen antialiased selection:bg-[#d9efe2] selection:text-[#111814]">
        {children}
      </body>
    </html>
  );
}
