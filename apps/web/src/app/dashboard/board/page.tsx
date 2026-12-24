"use client";

import { Suspense } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { CommandsTab } from "@/components/board/CommandsTab";
import { ConnectTab } from "@/components/board/ConnectTab";
import { MachineTab } from "@/components/board/MachineTab";
import { SettingsTab } from "@/components/board/SettingsTab";
import { WalletTab } from "@/components/board/WalletTab";
import { DashboardShell } from "@/components/DashboardShell";
import { isEmpty } from "@/components/BoardCard";
import { Journey } from "@/components/Journey";
import { BoardState, Loading, Notice, PageHead, Tabs } from "@/components/ui";
import { apiFetch } from "@/lib/api";
import { boardThing } from "@/lib/art";
import { chipLabel } from "@/lib/format";
import { useLoad, useTab } from "@/lib/hooks";
import { isTestnet } from "@/lib/network";
import type { ActivityRecord, BoardInProject, Command, Wallet } from "@/lib/types";

const TABS = [
  { id: "wallet", label: "Wallet" },
  { id: "machine", label: "Machine" },
  { id: "connect", label: "Connect" },
  { id: "commands", label: "Orders" },
  { id: "settings", label: "Settings" },
] as const;
const TAB_IDS = TABS.map((t) => t.id);

interface BoardDetail {
  device: BoardInProject;
  deviceSecret?: string;
  serverKey?: string;
  events: ActivityRecord[];
  commands: Command[];
}

/** What is left to do with a new board. It goes away once the board has done something by itself. */
function BoardJourney({ board }: { board: BoardInProject }) {
  const { data: wallet } = useLoad(() => apiFetch<Wallet>(`/v1/devices/${board.id}/wallet`), 8000);
  if (!wallet) return null;
  const page = `/dashboard/board?id=${board.id}`;
  return (
    <div className="mb-6">
      <Journey
        label={`First steps of ${board.name}`}
        steps={[
          { thing: "wallet", title: "Its wallet is ready", body: "Nothing else to create.", done: true },
          { thing: boardThing(board.chip_type), title: "Connect it", body: board.has_machine ? "Its program is ready to upload." : "Copy its code and upload it.", done: Boolean(board.last_seen_at), href: `${page}&tab=connect` },
          { thing: "coin", title: "Load it", body: isTestnet(board.chain) ? "Send test ETH to its address." : "Send ETH to its address.", done: !isEmpty(wallet), href: `${page}&tab=wallet` },
          board.has_machine
            ? { thing: "blocks", title: "Watch it work", body: "Here, or on the real board.", href: `${page}&tab=machine` }
            : { thing: "battery", title: "Make it buy", body: "Copy an example, below its code.", href: `${page}&tab=connect` },
        ]}
      />
    </div>
  );
}

function BoardDetailView({ id }: { id: string }) {
  const { data, error, reload } = useLoad(() => apiFetch<BoardDetail>(`/v1/devices/${id}`), 4000);
  // A board that never connected needs the steps, not an empty wallet.
  const [tab, setTab] = useTab(TAB_IDS, data && !data.device.last_seen_at ? (data.device.has_machine ? "machine" : "connect") : "wallet");

  if (!data) return error ? <Notice tone="bad">{error}</Notice> : <Loading what="the board" />;
  const { device: board, events, commands, deviceSecret = "", serverKey = "" } = data;

  return (
    <>
      <p className="mb-3">
        <Link href="/dashboard" className="link">
          Boards
        </Link>
      </p>
      <PageHead title={board.name} art={boardThing(board.chip_type)}>
        <span className="flex flex-wrap items-center gap-x-4 gap-y-1 text-base">
          <BoardState board={board} />
          <span>{chipLabel(board.chip_type)}</span>
          <code className="text-[0.85rem]">{board.route}</code>
        </span>
      </PageHead>
      {error && (
        <div className="mb-6">
          <Notice tone="bad">{error}</Notice>
        </div>
      )}
      {board.is_active && !events.some((e) => !e.by_owner) && <BoardJourney board={board} />}
      <Tabs label={`Sections of ${board.name}`} tabs={TABS} current={tab} onChange={setTab} />
      {tab === "wallet" && <WalletTab board={board} activity={events} reload={reload} />}
      {tab === "machine" && <MachineTab board={board} secret={deviceSecret} onConnect={() => setTab("connect")} />}
      {tab === "connect" && <ConnectTab board={board} secret={deviceSecret} projectKey={serverKey} />}
      {tab === "commands" && <CommandsTab board={board} commands={commands} reload={reload} />}
      {tab === "settings" && <SettingsTab board={board} secret={deviceSecret} reload={reload} />}
    </>
  );
}

/** The board is in the address (?id=…): the whole site is made of plain files, one per screen. */
function OpenBoard() {
  const id = useSearchParams().get("id") ?? "";
  return id ? <BoardDetailView key={id} id={encodeURIComponent(id)} /> : <Notice tone="bad">This address does not say which board to open.</Notice>;
}

export default function BoardPage() {
  return (
    <DashboardShell>
      <Suspense fallback={<Loading what="the board" />}>
        <OpenBoard />
      </Suspense>
    </DashboardShell>
  );
}
