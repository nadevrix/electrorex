"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { AddBoard } from "@/components/AddBoard";
import { useRex } from "@/components/assistant/Rex";
import { MachineIdeas } from "@/components/MachineIdeas";
import { Panel } from "@/components/ui";
import { createWithMachine } from "@/lib/assistant";
import { useT } from "@/lib/i18n";
import type { ProjectSummary } from "@/lib/types";

/** A new board starts from what it will do. Whoever only wants the wallet has the form below. */
export function StartHere({ projects }: { projects: ProjectSummary[] }) {
  const router = useRouter();
  const { available, ask } = useRex();
  const t = useT();
  const [idea, setIdea] = useState("");
  function submit(e: FormEvent) {
    e.preventDefault();
    ask(idea);
    setIdea("");
  }
  return (
    <div className="space-y-6">
      <Panel title={t("What do you want your board to do?")} intro={available ? t("Say it in your own words, or start from one of these. You can watch it work before you buy anything.") : t("Start from one of these. You can watch it work before you buy anything.")}>
        {available && (
          <form onSubmit={submit} className="mb-6 flex flex-wrap items-center gap-3">
            <img src="/art/rex-face.webp" alt="" width={192} height={192} className="h-16 w-16 flex-none" />
            <label htmlFor="idea" className="sr-only">
              {t("What do you want your board to do?")}
            </label>
            <input id="idea" className="field min-w-0 flex-[1_1_16rem]" maxLength={1000} autoComplete="off" placeholder={t("Open the gate when someone pays 1 USDC")} value={idea} onChange={(e) => setIdea(e.target.value)} />
            <button type="submit" className="btn btn-amber" disabled={!idea.trim()}>
              {t("Build it with Rex")}
            </button>
          </form>
        )}
        <MachineIdeas button={t("Create this board")} onPick={async (machine) => router.push(`/dashboard/board?id=${await createWithMachine(machine)}&tab=machine`)} />
      </Panel>
      <Panel art="wallet" title={t("Or just its wallet")} intro={t("For a board you program yourself, with our library.")} className="max-w-3xl">
        <AddBoard projects={projects} />
      </Panel>
    </div>
  );
}
