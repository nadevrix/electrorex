"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { Thing } from "@/components/Thing";
import { Field, Notice } from "@/components/ui";
import { apiFetch } from "@/lib/api";
import { boardThing } from "@/lib/art";
import { useAction } from "@/lib/hooks";
import { useT } from "@/lib/i18n";
import { currentNetworkKey } from "@/lib/network";
import { BOARD_KINDS, type BoardKind } from "@/lib/snippets";
import type { Board, ProjectSummary } from "@/lib/types";

const NEW_PROJECT = "new";

/** Creates the board and its wallet, and the first project if there is none. */
export function AddBoard({ projects }: { projects: ProjectSummary[] }) {
  const router = useRouter();
  const t = useT();
  const [name, setName] = useState("");
  const [kind, setKind] = useState<BoardKind>("ESP32");
  const [project, setProject] = useState(projects[0]?.slug ?? NEW_PROJECT);
  const [projectName, setProjectName] = useState("");
  const { busy, error, run } = useAction();

  function submit(e: FormEvent) {
    e.preventDefault();
    void run(async () => {
      let slug = project;
      if (slug === NEW_PROJECT) {
        const { server } = await apiFetch<{ server: ProjectSummary }>("/v1/servers", {
          method: "POST",
          body: JSON.stringify({ name: projectName.trim() || t("My project"), chain: currentNetworkKey() }),
        });
        slug = server.slug;
        setProject(slug); // so a retry does not create it twice
      }
      const { device } = await apiFetch<{ device: Board }>(`/v1/servers/${slug}/devices`, {
        method: "POST",
        body: JSON.stringify({ name: name.trim(), chipType: kind }),
      });
      router.push(`/dashboard/board?id=${device.id}&tab=connect`);
    });
  }

  return (
    <form onSubmit={submit} className="space-y-6">
      <Field id="board-name" label={t("Board name")} hint={t("Anything that helps you recognize it.")}>
        <input
          id="board-name"
          className="field"
          required
          maxLength={64}
          autoComplete="off"
          placeholder={t("Entrance kiosk")}
          aria-describedby="board-name-hint"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </Field>

      <fieldset>
        <legend className="mb-1.5 font-semibold">{t("Which board is it?")}</legend>
        <div className="grid grid-cols-2 gap-3">
          {BOARD_KINDS.map((k) => (
            <label
              key={k.id}
              className="idea relative flex min-w-0 cursor-pointer flex-col last:odd:col-span-2 rounded-xl border-2 border-stone-line bg-[#fbf9ef] p-3 text-center has-checked:border-amber has-checked:bg-[#fff1d0] has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-resin sm:p-4"
            >
              <input type="radio" name="kind" value={k.id} checked={kind === k.id} onChange={() => setKind(k.id)} className="absolute left-3 top-3 h-5 w-5 accent-resin" />
              <Thing name={boardThing(k.id)} width={200} eager className="mx-auto h-20 w-auto max-w-[85%] sm:h-28" />
              <span className="mt-2 min-w-0">
                <span className="block font-bold">{t(k.name)}</span>
                <span className="block text-[0.88rem] leading-snug text-ink-soft">{t(k.note)}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      {projects.length > 0 && (
        <Field id="board-project" label={t("Project")} hint={t("A group of boards that belong together.")}>
          <select id="board-project" className="field" value={project} aria-describedby="board-project-hint" onChange={(e) => setProject(e.target.value)}>
            {projects.map((p) => (
              <option key={p.slug} value={p.slug}>
                {p.name}
              </option>
            ))}
            <option value={NEW_PROJECT}>{t("New project…")}</option>
          </select>
        </Field>
      )}
      {projects.length > 0 && project === NEW_PROJECT && (
        <Field id="project-name" label={t("Project name")}>
          <input id="project-name" className="field" required maxLength={64} autoComplete="off" value={projectName} onChange={(e) => setProjectName(e.target.value)} />
        </Field>
      )}

      {error && <Notice tone="bad">{error}</Notice>}
      <button type="submit" disabled={busy} className="btn btn-amber px-6">
        {busy ? t("Creating its wallet…") : t("Create its wallet")}
        {!busy && <ArrowRight className="h-5 w-5" aria-hidden="true" />}
      </button>
    </form>
  );
}
