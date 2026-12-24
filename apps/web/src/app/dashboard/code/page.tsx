import type { Metadata } from "next";
import { CodePage } from "@/components/CodePage";
import { DashboardShell } from "@/components/DashboardShell";
import { PageHead } from "@/components/ui";
import { T } from "@/lib/i18n";

export const metadata: Metadata = { title: "Code" };

export default function DashboardCodePage() {
  return (
    <DashboardShell>
      <PageHead title={<T>Code for your board</T>}><T>One line for each thing a wallet can do.</T></PageHead>
      <CodePage signedIn />
    </DashboardShell>
  );
}
