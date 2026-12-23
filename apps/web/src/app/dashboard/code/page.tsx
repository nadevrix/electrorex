import type { Metadata } from "next";
import { CodePage } from "@/components/CodePage";
import { DashboardShell } from "@/components/DashboardShell";
import { PageHead } from "@/components/ui";

export const metadata: Metadata = { title: "Code" };

export default function DashboardCodePage() {
  return (
    <DashboardShell>
      <PageHead title="Code for your board">One line for each thing a wallet can do.</PageHead>
      <CodePage signedIn />
    </DashboardShell>
  );
}
