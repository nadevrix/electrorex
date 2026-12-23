"use client";

import { useMemo, useState } from "react";
import { ActivityList } from "@/components/ActivityList";
import { DashboardShell } from "@/components/DashboardShell";
import { Field, Loading, Notice, PageHead, Panel } from "@/components/ui";
import { apiFetch } from "@/lib/api";
import { useLoad } from "@/lib/hooks";
import type { ActivityRecord, BoardInProject } from "@/lib/types";

const PAGE = 50;
const STATUSES: Array<[string, string]> = [
  ["", "All"],
  ["TX_CONFIRMED", "Confirmed"],
  ["QUEUED", "On their way"],
  ["FAILED", "Failed"],
];

export default function ActivityPage() {
  const [route, setRoute] = useState("");
  const [status, setStatus] = useState("");
  const { data: boardsData } = useLoad(() => apiFetch<{ devices: BoardInProject[] }>("/v1/devices"));
  const boards = useMemo(() => new Map((boardsData?.devices ?? []).map((b) => [b.route, { id: b.id, name: b.name }])), [boardsData]);

  return (
    <DashboardShell>
      <PageHead title="Activity" art="coin">Everything your boards have done, newest first.</PageHead>
      <div className="mb-6 grid gap-4 sm:max-w-xl sm:grid-cols-2">
        <Field id="f-board" label="Board">
          <select id="f-board" className="field" value={route} onChange={(e) => setRoute(e.target.value)}>
            <option value="">All boards</option>
            {(boardsData?.devices ?? []).map((b) => (
              <option key={b.id} value={b.route}>
                {b.name}
              </option>
            ))}
          </select>
        </Field>
        <Field id="f-status" label="Result">
          <select id="f-status" className="field" value={status} onChange={(e) => setStatus(e.target.value)}>
            {STATUSES.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <Results key={`${route}|${status}`} route={route} status={status} boards={boards} />
    </DashboardShell>
  );
}

function Results({ route, status, boards }: { route: string; status: string; boards: Map<string, { id: string; name: string }> }) {
  const [limit, setLimit] = useState(PAGE);
  const query = new URLSearchParams({ limit: String(limit), ...(route ? { route } : {}), ...(status ? { status } : {}) });
  const { data, error, reload } = useLoad(() => apiFetch<{ events: ActivityRecord[] }>(`/v1/events?${query}`), 8000);

  if (!data) return error ? <Notice tone="bad">{error}</Notice> : <Loading what="the activity" />;
  return (
    <Panel>
      <ActivityList
        items={data.events}
        boards={boards}
        empty={route || status ? "Nothing matches these filters." : "Nothing yet. When a board pays, buys or records something, it shows up here."}
      />
      {data.events.length >= limit && limit < 200 && (
        <button
          type="button"
          className="btn btn-stone btn-sm mt-6"
          onClick={() => {
            setLimit(200);
            setTimeout(() => void reload(), 0);
          }}
        >
          Show more
        </button>
      )}
    </Panel>
  );
}
