"use client";

import Link from "next/link";
import { FolderOpen, Plus } from "lucide-react";
import { BoardCard } from "@/components/BoardCard";
import { DashboardShell } from "@/components/DashboardShell";
import { Journey, type JourneyStep } from "@/components/Journey";
import { StartHere } from "@/components/StartHere";
import { Loading, Notice, PageHead } from "@/components/ui";
import { apiFetch } from "@/lib/api";
import { useLoad } from "@/lib/hooks";
import { useT, type Translate } from "@/lib/i18n";
import { useNetwork, useOnNetwork } from "@/lib/network";
import type { BoardInProject, ProjectSummary } from "@/lib/types";

const firstSteps = (testnet: boolean, t: Translate): JourneyStep[] => [
  { thing: "wallet", title: t("Say what it does"), body: t("Its wallet is created with it.") },
  { thing: "esp32", title: t("Connect the board"), body: t("Copy the code we prepare for you.") },
  { thing: "coin", title: t("Load it"), body: testnet ? t("With free test money.") : t("Send ETH to its address.") },
  { thing: "battery", title: t("Make it buy"), body: t("With one line of code.") },
];

export default function BoardsPage() {
  const { current } = useNetwork();
  const t = useT();
  const onNetwork = useOnNetwork();
  const { data: all, error } = useLoad(
    async () => {
      const [{ devices }, { servers }] = await Promise.all([
        apiFetch<{ devices: BoardInProject[] }>("/v1/devices"),
        apiFetch<{ servers: ProjectSummary[] }>("/v1/servers"),
      ]);
      return { boards: devices, projects: servers };
    },
    10_000
  );

  const data = all && { boards: onNetwork(all.boards), projects: onNetwork(all.projects) };
  if (!data) {
    return <DashboardShell>{error ? <Notice tone="bad">{error}</Notice> : <Loading what={t("your boards")} />}</DashboardShell>;
  }

  if (data.boards.length === 0) {
    return (
      <DashboardShell>
        <PageHead title={t("Give your first board a wallet")}>{current.testnet ? t("It takes a few minutes, and the test money is free.") : t("It takes a few minutes.")}</PageHead>
        <Journey steps={firstSteps(current.testnet, t)} label={t("First steps")} />
        <div className="mt-6">
          <StartHere key={current.key} projects={data.projects} />
        </div>
      </DashboardShell>
    );
  }

  const groups = data.projects
    .map((project) => ({ project, boards: data.boards.filter((b) => b.server_slug === project.slug) }))
    .filter((g) => g.boards.length > 0 || data.projects.length > 1);

  return (
    <DashboardShell>
      <PageHead
        title={t("Your boards")}
        action={
          <Link href="/dashboard/boards/new" className="btn btn-amber">
            <Plus className="h-5 w-5" aria-hidden="true" /> {t("Add a board")}
          </Link>
        }
      >
        {t("Each one has its own wallet on Arbitrum.")}
      </PageHead>
      {error && <Notice tone="bad">{error}</Notice>}
      <div className="space-y-10">
        {groups.map(({ project, boards }) => (
          <section key={project.slug} aria-label={project.name}>
            <div className="mb-4 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
              <h2 className="text-lg font-extrabold">{project.name}</h2>
              <Link href={`/dashboard/project?slug=${project.slug}`} className="link inline-flex items-center gap-1.5">
                <FolderOpen className="h-4 w-4" aria-hidden="true" /> {t("Open project")}
              </Link>
            </div>
            {boards.length === 0 ? (
              <p className="text-ink-soft">{t("No boards in this project yet.")}</p>
            ) : (
              <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
                {boards.map((b) => (
                  <BoardCard key={b.id} board={b} />
                ))}
              </ul>
            )}
          </section>
        ))}
      </div>
    </DashboardShell>
  );
}
