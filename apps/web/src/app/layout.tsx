import type { Metadata, Viewport } from "next";
import "@fontsource-variable/schibsted-grotesk/wght.css";
import "@fontsource/dela-gothic-one/latin-400.css";
import "@fontsource/dela-gothic-one/latin-ext-400.css";
import "@fontsource/jetbrains-mono/latin-400.css";
import "@fontsource/jetbrains-mono/latin-500.css";
import "./globals.css";
import { MOTION_SCRIPT } from "@/lib/motion-script";

const ABOUT = "Give your ESP32, ESP8266, Arduino or Raspberry Pi its own wallet on Arbitrum. The board asks, Electrorex signs and pays the network fee.";
/** What other apps show when someone shares the link. The picture is made by tools/art/share.py. */
const SHARED = {
  title: "Electrorex: a wallet for every microcontroller",
  description: ABOUT,
  images: [{ url: "/share.jpg", width: 1200, height: 630, alt: "The robot T-Rex of Electrorex in a dark forest, over its name" }],
};

export const metadata: Metadata = {
  metadataBase: new URL("https://electrorex.pages.dev"),
  title: { default: "Electrorex: a wallet for every microcontroller", template: "%s · Electrorex" },
  description: ABOUT,
  openGraph: { ...SHARED, type: "website", siteName: "Electrorex" },
  twitter: { ...SHARED, card: "summary_large_image" },
  icons: { icon: "/assets/electrorex-emblem.png" },
};

export const viewport: Viewport = { themeColor: "#0b110d" };

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" data-scroll-behavior="smooth" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: MOTION_SCRIPT }} />
      </head>
      <body className="antialiased">{children}</body>
    </html>
  );
}
