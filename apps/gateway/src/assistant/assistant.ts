import { isAddress } from "viem";
import { CHAIN_CONFIGS, parseChainKey } from "../config/env.js";
import type { DbClient } from "../infra/db.js";
import { checkMachine, viewMachine, type Machine } from "../machine/index.js";
import { describeRules } from "../machine/recipe.js";
import { parseFunctionSignature } from "../modules/abi.js";
import { ValidationError } from "../modules/values.js";
import { languageOf } from "./language.js";
import type { Ai, ChatMessage, ToolCall } from "./model.js";
import { spending, systemPrompt, type BoardSummary } from "./prompt.js";
import { TOOLS } from "./tools.js";

type Target = { id: string; name: string };
/** Something the assistant suggests. The dashboard does it with the same requests as its own buttons, if the person agrees. */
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

/** Questions to the model for one message: the free plan of the host counts every one of them. */
const MAX_TURNS = 4;
const REMEMBERED = 8;
/** Letters of earlier proposals that are read again each time. The last ones go first. */
const REMEMBERED_LETTERS = 16_000;

const parseArgs = (call: ToolCall): Record<string, unknown> => {
  try {
    const args = JSON.parse(call.function.arguments || "{}");
    return typeof args === "object" && args !== null && !Array.isArray(args) ? args : {};
  } catch {
    throw new ValidationError("The arguments are not valid JSON.");
  }
};

export async function listBoards(db: DbClient, userId: string): Promise<BoardSummary[]> {
  const { rows } = await db.query<BoardSummary>(
    `SELECT d.id, d.name, d.chip_type, s.name AS project, s.slug AS project_slug, d.is_active,
            COALESCE(d.last_seen_at > now() - interval '120 seconds', false) AS is_online, d.machine IS NOT NULL AS has_machine
     FROM devices d JOIN servers s ON s.id = d.server_id WHERE d.user_id = $1 ORDER BY d.created_at DESC LIMIT 25`,
    [userId]
  );
  return rows;
}

/** The call that would make this proposal again. */
function asCall(p: Proposal): [tool: string, args: object] {
  const board_name = p.board?.name;
  switch (p.type) {
    case "machine":
      return ["build_machine", { ...(board_name && { board_name }), ...p.machine }];
    case "limits":
      return ["set_limits", { board_name, ...(p.dailySpendLimit !== undefined && { daily_eth: p.dailySpendLimit ?? "none" }), daily_actions: p.maxDailyTx, only_approved_contracts: p.walletAccess && p.walletAccess === "LINKED_ONLY" }];
    case "pause":
      return ["pause_board", { board_name, paused: p.paused }];
    case "order":
      return ["send_order", { board_name, order: p.action }];
    case "contract":
      return ["approve_contract", { board_name, name: p.name, address: p.address, functions: p.functions }];
  }
}

/**
 * What the model remembers of a message. A proposal goes back as the call that made it: written as text, the model
 * copies that text the next time instead of calling the tool, and then there is no card.
 */
function recall(m: AssistantMessage, i: number, fits: boolean): ChatMessage[] {
  const content = m.content.slice(0, 4000);
  if (!m.proposal || !fits) return [{ role: m.role, content }];
  const [name, args] = asCall(m.proposal);
  const id = `past_${i}`;
  const state = m.outcome === "done" ? "The person approved it." : m.outcome === "dismissed" ? "The person said no." : "The card is waiting for the person.";
  return [
    { role: "assistant", content: "", tool_calls: [{ id, type: "function", function: { name, arguments: JSON.stringify({ ...args, say: content }) } }] },
    { role: "tool", tool_call_id: id, content: state },
  ];
}

export async function answer(deps: { db: DbClient; ai: Ai; userId: string; history: AssistantMessage[]; message: string; openBoardId?: string }): Promise<{ content: string; proposal: Proposal | null }> {
  const { db, ai, userId } = deps;
  const boards = await listBoards(db, userId);
  const open = boards.find((b) => b.id === deps.openBoardId);
  const { rows: chains } = await db.query<{ chain: string }>("SELECT chain FROM servers WHERE user_id = $1 ORDER BY created_at DESC LIMIT 1", [userId]);
  const network = CHAIN_CONFIGS[parseChainKey(chains[0]?.chain)].name;

  const past = deps.history.slice(-REMEMBERED);
  const lastMachine = past.map((m) => m.proposal?.type).lastIndexOf("machine");
  const messages: ChatMessage[] = [
    { role: "system", content: systemPrompt(boards, open, network) },
    ...past.flatMap((m, i) => recall(m, i, past.slice(i).reduce((sum, { proposal }) => sum + (proposal ? JSON.stringify(proposal).length : 0), 0) <= REMEMBERED_LETTERS)),
  ];
  if (open?.has_machine && lastMachine < 0) {
    const { rows } = await db.query<{ machine: Machine }>("SELECT machine FROM devices WHERE id = $1", [open.id]);
    messages.push({ role: "system", content: `What this board does now: ${JSON.stringify(rows[0]?.machine)}` });
  }
  const language = languageOf(deps.message);
  const write = `Everything you write to the person, also titles and labels, is in ${language ?? "the language of their last message"}.${language === "Spanish" ? ' A board is "placa" and a wallet is "billetera".' : ""}`;
  messages.push({ role: "system", content: write }, { role: "user", content: deps.message });

  const find = (args: Record<string, unknown>): BoardSummary => {
    const wanted = String(args.board_name ?? "").trim().toLowerCase();
    const found = boards.find((b) => b.name.toLowerCase() === wanted) ?? boards.find((b) => wanted && b.name.toLowerCase().includes(wanted)) ?? (wanted ? undefined : open);
    if (!found) throw new ValidationError(`There is no board called "${wanted}". The boards are: ${boards.map((b) => b.name).join(", ") || "none"}.`);
    return found;
  };

  let proposal: Proposal | null = null;
  let said = "";
  const use = async (call: ToolCall): Promise<string> => {
    const args = parseArgs(call);
    const shown = "The card is ready, and nothing has been done yet: it waits for the person. Do not call more tools. Answer now, in their language, in at most 3 short sentences, with what will happen if they approve it.";
    switch (call.function.name) {
      case "look_at_board":
        return lookAtBoard(db, find(args).id);
      case "build_machine": {
        const named = args.board_name ? find(args) : null;
        // The model sometimes picks any board. Only one that the person means can lose what it does now.
        const told = [deps.message, ...past.filter((m) => m.role === "user").map((m) => m.content)].join("\n").toLowerCase();
        const last = past[lastMachine]?.proposal;
        const meant = named && (named.id === open?.id || mentions(told, named.name) || (last?.type === "machine" && last.board?.id === named.id));
        const target = meant ? named : null;
        const { machine, problems } = checkMachine(target ? { ...args, board: target.chip_type === "LINUX" ? "RASPBERRY_PI" : target.chip_type } : args);
        if (problems.length) throw new ValidationError(problems.join(" "));
        proposal = { type: "machine", board: target && { id: target.id, name: target.name }, machine };
        const { missing, rules } = viewMachine(machine);
        const does = rules.map((r) => `${r.when}: ${r.then.join("; when that ends, ")}.`).join(" ");
        return `${target ? `It replaces what the board ${JSON.stringify(target.name)} does now.` : "It goes on a new board of its own, created when they approve it: do not mention the other boards."} This is exactly what it will do, one step after another: ${does} If it is not what the person asked for, call build_machine again. If it is: ${shown.replace("Do not call more tools. ", "")}${missing.length ? ` The person still has to write ${missing.length} address: ${missing.map((m) => m.who).join(", ")}. Say so.` : ""}`;
      }
      case "set_limits": {
        const { id, name } = find(args);
        const eth = args.daily_eth === undefined ? undefined : String(args.daily_eth).trim().toLowerCase();
        if (eth !== undefined && eth !== "none" && !/^\d{1,9}(\.\d{1,18})?$/.test(eth)) throw new ValidationError('daily_eth must be an amount such as "0.05", or "none".');
        const count = args.daily_actions === undefined ? undefined : Number(args.daily_actions);
        if (count !== undefined && (!Number.isInteger(count) || count < 1 || count > 1_000_000)) throw new ValidationError("daily_actions must be a whole number, 1 or more.");
        const only = args.only_approved_contracts;
        if (eth === undefined && count === undefined && typeof only !== "boolean") throw new ValidationError("Say which limit changes.");
        proposal = {
          type: "limits",
          board: { id, name },
          ...(eth !== undefined && { dailySpendLimit: eth === "none" ? null : eth }),
          ...(count !== undefined && { maxDailyTx: count }),
          ...(typeof only === "boolean" && { walletAccess: only ? "LINKED_ONLY" : "OPEN" }),
        };
        return shown;
      }
      case "pause_board": {
        const { id, name } = find(args);
        proposal = { type: "pause", board: { id, name }, paused: args.paused !== false };
        return shown;
      }
      case "send_order": {
        const { id, name } = find(args);
        const action = String(args.order ?? "").trim().toUpperCase().replace(/[^A-Z0-9]+/g, "_").slice(0, 32);
        if (!action) throw new ValidationError("The order needs a word, such as OPEN.");
        proposal = { type: "order", board: { id, name }, action };
        return shown;
      }
      case "approve_contract": {
        const { id, name, project_slug } = find(args);
        if (typeof args.address !== "string" || !isAddress(args.address, { strict: false })) throw new ValidationError("You need the address of the contract, 0x and 40 characters. Ask the person for it.");
        const functions = Array.isArray(args.functions) ? args.functions.map(String) : [];
        if (!functions.length) throw new ValidationError('Say which functions, such as "buy(uint256)".');
        functions.forEach((f) => parseFunctionSignature(f, "write"));
        proposal = { type: "contract", board: { id, name }, project: project_slug, name: String(args.name ?? "Contract").slice(0, 64), address: args.address.toLowerCase(), functions };
        return shown;
      }
      default:
        throw new ValidationError(`There is no tool called ${call.function.name}.`);
    }
  };

  let content = "";
  for (let turn = 0; turn < MAX_TURNS; turn++) {
    const reply = await ai({ messages, tools: TOOLS, max_tokens: 3000, reasoning_effort: "low" });
    content = reply.content || content;
    if (!reply.toolCalls.length) break;
    [proposal, said] = [null, ""];
    messages.push({ role: "assistant", content: reply.content, tool_calls: reply.toolCalls, ...(reply.raw !== undefined && { raw: reply.raw }) });
    for (const call of reply.toolCalls) {
      const result = await use(call).catch((err) => {
        if (err instanceof ValidationError) return `It did not work: ${err.message} Correct it and call the tool again.`;
        throw err;
      });
      messages.push({ role: "tool", tool_call_id: call.id, content: `${result}\n${write}` });
      if (proposal) said = String(parseArgs(call).say ?? "").trim();
    }
    if (said) break;
  }
  return { content: said || content || (proposal ? "Here it is. Look at it and approve it if it is what you want." : "I could not work that out. Try saying it in another way."), proposal };
}

/** "My door" is the board called Door. "A door that opens…" is something new. */
const mentions = (said: string, name: string) => said.replaceAll(/(?<!\p{L})(an?|una?|uma?)\s+(\p{L}+)/gu, (all, _article, noun: string) => (noun === name.toLowerCase() ? "" : all)).includes(name.toLowerCase());

async function lookAtBoard(db: DbClient, id: string): Promise<string> {
  const [{ rows }, { rows: events }] = await Promise.all([
    db.query<{ name: string; chip_type: string; is_active: boolean; last_seen_at: Date | null; daily_limit_enabled: boolean; max_daily_tx: number; wallet_access: string; daily_spend_limit_wei: string | null; machine: Machine | null }>(
      "SELECT name, chip_type, is_active, last_seen_at, daily_limit_enabled, max_daily_tx, wallet_access, daily_spend_limit_wei, machine FROM devices WHERE id = $1",
      [id]
    ),
    db.query<Record<string, unknown>>(
      `SELECT action, subject, value, unit, function_name, contract_target, status, error_message, created_at
       FROM events WHERE device_ref = $1 ORDER BY created_at DESC LIMIT 8`,
      [id]
    ),
  ]);
  const d = rows[0]!;
  return JSON.stringify({
    board: d.name,
    kind: d.chip_type,
    paused: !d.is_active,
    last_connected: d.last_seen_at ?? "never",
    may_spend: spending(d.daily_spend_limit_wei),
    actions_a_day: d.daily_limit_enabled ? d.max_daily_tx : "no limit",
    contracts: d.wallet_access === "OPEN" ? "any" : "only the approved ones",
    does: d.machine ? describeRules(d.machine) : "nothing set up with you",
    last_activity: events.map((e) => Object.fromEntries(Object.entries(e).filter(([, v]) => v !== null && v !== ""))),
  });
}
