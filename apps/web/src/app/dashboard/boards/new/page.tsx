"use client";

import { DashboardShell } from "@/components/DashboardShell";
import { StartHere } from "@/components/StartHere";
import { Loading, Notice, PageHead } from "@/components/ui";
import { apiFetch } from "@/lib/api";
import { useLoad } from "@/lib/hooks";
import { useNetwork, useOnNetwork } from "@/lib/network";
import type { ProjectSummary } from "@/lib/types";

export default function NewBoardPage() {
  const { current } = useNetwork();
  const onNetwork = useOnNetwork();
  const { data, error } = useLoad(() => apiFetch<{ servers: ProjectSummary[] }>("/v1/servers"));
  return (
    <DashboardShell>
      <PageHead title="Add a board" art="wallet">
        Its wallet is created with it, and never changes.
      </PageHead>
      {error && <Notice tone="bad">{error}</Notice>}
      {data ? <StartHere key={current.key} projects={onNetwork(data.servers)} /> : !error && <Loading what="your projects" />}
    </DashboardShell>
  );
}
