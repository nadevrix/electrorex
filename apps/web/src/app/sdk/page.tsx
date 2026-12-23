import type { Metadata } from "next";
import { CodePage } from "@/components/CodePage";
import { PageHead } from "@/components/ui";
import { SiteHeader } from "@/components/SiteHeader";

export const metadata: Metadata = { title: "Code for your board" };

export default function PublicCodePage() {
  return (
    <div className="slab-quiet on-stone min-h-dvh pb-16">
      <div className="shell-bar slate relative">
        <SiteHeader />
      </div>
      <main className="mx-auto max-w-6xl px-4 pt-12 sm:px-6">
        <PageHead title="Code for your board">One line for each thing a wallet can do. For ESP32, ESP8266, Arduino, Raspberry Pi and anything else that can send a web request.</PageHead>
        <CodePage signedIn={false} />
      </main>
    </div>
  );
}
