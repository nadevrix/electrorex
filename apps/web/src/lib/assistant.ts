import { apiFetch } from "./api";
import { translate, type Translate } from "./i18n";
import type { Machine } from "./machine";
import { currentNetworkKey } from "./network";
import type { Board, ProjectSummary } from "./types";

type Target = { id: string; name: string };
/** Something the assistant suggests. Nothing happens until the person presses the button of its card. */
export type Proposal =
  | { type: "machine"; board: Target | null; machine: Machine }
  | { type: "limits"; board: Target; dailySpendLimit?: string | null; maxDailyTx?: number; walletAccess?: "OPEN" | "LINKED_ONLY" }
  | { type: "pause"; board: Target; paused: boolean }
  | { type: "order"; board: Target; action: string }
  | { type: "contract"; board: Target; project: string; name: string; address: string; functions: string[] };

export interface AssistantMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  proposal: Proposal | null;
  outcome: "done" | "dismissed" | null;
}

/** Tells the pages that something of theirs changed from the assistant. */
export const CHANGED = "electrorex:changed";

const post = <T>(path: string, body: unknown) => apiFetch<T>(path, { method: "POST", body: JSON.stringify(body) });

/** Creates a board that already knows what it does, and the first project if there is none. */
export async function createWithMachine(machine: Machine, name = machine.title): Promise<string> {
  const chain = currentNetworkKey();
  const { servers } = await apiFetch<{ servers: ProjectSummary[] }>("/v1/servers");
  const slug = servers.find((s) => s.chain === chain)?.slug ?? (await post<{ server: ProjectSummary }>("/v1/servers", { name: translate("My project"), chain })).server.slug;
  const { device } = await post<{ device: Board }>(`/v1/servers/${slug}/devices`, { name: name.slice(0, 64), chipType: machine.board });
  await post(`/v1/devices/${device.id}/machine`, machine);
  return device.id;
}

/** Does what a card says, with the same requests as the rest of the dashboard. Returns where to go next, if anywhere. */
export async function carryOut(p: Proposal): Promise<string | null> {
  switch (p.type) {
    case "machine": {
      const id = p.board?.id ?? (await createWithMachine(p.machine));
      if (p.board) await post(`/v1/devices/${id}/machine`, p.machine);
      return `/dashboard/board?id=${id}&tab=machine`;
    }
    case "limits":
      await post(`/v1/devices/${p.board.id}/policy`, {
        ...(p.dailySpendLimit !== undefined && { dailySpendLimit: p.dailySpendLimit }),
        ...(p.maxDailyTx !== undefined && { maxDailyTx: p.maxDailyTx, dailyLimitEnabled: true }),
        ...(p.walletAccess && { walletAccess: p.walletAccess }),
      });
      return null;
    case "pause":
      await post(`/v1/devices/${p.board.id}/kill`, { isActive: !p.paused });
      return null;
    case "order":
      await post(`/v1/devices/${p.board.id}/commands`, { action: p.action, params: {}, ttlSeconds: 300 });
      return null;
    case "contract":
      await post(`/v1/servers/${p.project}/contracts`, { name: p.name, contractAddress: p.address, functions: p.functions });
      return null;
  }
}

/** The card in words: its title, what will happen, and its button. */
export function wording(p: Proposal, t: Translate = translate): { title: string; lines: string[]; button: string; done: string } {
  switch (p.type) {
    case "machine":
      return p.board
        ? { title: p.machine.title, lines: [t("It replaces what {board} does now.", { board: p.board.name })], button: t("Put it on {board}", { board: p.board.name }), done: t("Ready") }
        : { title: p.machine.title, lines: [t("A new board, with its own wallet and its code ready.")], button: t("Create this board"), done: t("Board created") };
    case "limits":
      return {
        title: t("Limits for {board}", { board: p.board.name }),
        lines: [
          p.dailySpendLimit === null ? t("It can spend with no limit.") : p.dailySpendLimit !== undefined ? t("It can spend up to {amount} ETH in 24 hours.", { amount: p.dailySpendLimit }) : "",
          p.maxDailyTx !== undefined ? t("At most {count} payments and calls a day.", { count: p.maxDailyTx }) : "",
          p.walletAccess === "LINKED_ONLY" ? t("It can use only the contracts you approved.") : p.walletAccess === "OPEN" ? t("It can use any contract.") : "",
        ].filter(Boolean),
        button: t("Change the limits"),
        done: t("Limits changed"),
      };
    case "pause":
      return p.paused
        ? { title: t("Pause {board}", { board: p.board.name }), lines: [t("Its wallet does nothing until you turn it back on.")], button: t("Pause it"), done: t("Paused") }
        : { title: t("Turn {board} back on", { board: p.board.name }), lines: [t("Its wallet works again.")], button: t("Turn it on"), done: t("Back on") };
    case "order":
      return { title: t("Send {action} to {board}", { action: p.action, board: p.board.name }), lines: [t("If the board is connected, it gets the order at once. The order expires after 5 minutes.")], button: t("Send the order"), done: t("Order sent") };
    case "contract":
      return { title: t("Approve {name}", { name: p.name }), lines: [p.address, t("Functions: {list}", { list: p.functions.join(", ") })], button: t("Approve it"), done: t("Approved") };
  }
}
