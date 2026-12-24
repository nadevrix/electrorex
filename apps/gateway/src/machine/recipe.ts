import { isAddress, toFunctionSignature } from "viem";
import { parseFunctionSignature } from "../modules/abi.js";
import { ValidationError } from "../modules/values.js";
import { BOARD_PINS, DRIVES, MACHINE_BOARDS, PART_KINDS, partType, type Drives, type MachineBoard, type PartKind } from "./parts.js";

/**
 * A machine described with data: which parts it has and what it does. The assistant only fills this in; the
 * wiring (wiring.ts) and the program (program.ts) come out of it, always the same way.
 */
export interface Machine {
  title: string;
  board: MachineBoard;
  parts: Part[];
  rules: Rule[];
}
export interface Part {
  id: string;
  kind: PartKind;
  label: string;
  drives?: Drives;
}
export interface Rule {
  when: Trigger;
  then: Step[];
}
export type Trigger =
  | { event: "paid"; amount: string; token?: string }
  | { event: "pressed"; part: string }
  | { event: "above" | "below"; part: string; value: number }
  | { event: "every"; minutes: number }
  | { event: "order"; name: string };
export type Step =
  | { do: "turn_on"; part: string; seconds?: number }
  | { do: "turn_off"; part: string }
  | { do: "wait"; seconds: number }
  | { do: "pay"; to: string; who: string; amount: string; token?: string }
  | { do: "call_contract"; contract: string; who: string; function: string; args: unknown[]; value?: string }
  | { do: "give_nft"; collection: string; who: string; token_id: string; to: string }
  | { do: "record"; what: string; part?: string };

/** Steps count as they end up: eight things on together are 8 on, up to 8 waits and 8 off. */
const MAX = { parts: 8, rules: 8, steps: 24, seconds: 3600, minutes: 10_080, letters: 12_000 };
const AMOUNT = /^\d{1,9}(\.\d{1,18})?$/;
const TOKEN = /^([A-Za-z][A-Za-z0-9.]{1,10}|0x[0-9a-fA-F]{40})$/;

type Loose = Record<string, unknown>;
const isObject = (v: unknown): v is Loose => typeof v === "object" && v !== null && !Array.isArray(v);
/** A list of things; one thing alone counts as a list of one. */
const listOf = (v: unknown): Loose[] => (Array.isArray(v) ? v.filter(isObject) : isObject(v) ? [v] : []);
/** Text that ends up in comments and strings of a program: one line, without quotes or backslashes. */
const plain = (v: unknown, max: number) =>
  (typeof v === "string" ? v : "").normalize("NFC").replace(/[^\x20-\x7e\p{L}\p{N}]|["\\`]/gu, " ").replace(/\s+/g, " ").trim().slice(0, max);
/** Only the letters that every program accepts in a name. */
export const ascii = (v: string) => v.normalize("NFKD").replace(/[\u0300-\u036f]/g, "");
const identifier = (v: string) => ascii(v).toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").replace(/^(\d)/, "p$1").slice(0, 20);

/** Steps are done one after another. Those marked "together" with the next one become: all on, wait, each one off in its time. */
function untangle(raw: Loose[]): Loose[] {
  const out: Loose[] = [];
  for (let i = 0; i < raw.length; i++) {
    const group = [raw[i]!];
    while (group.at(-1)!.do === "turn_on" && group.at(-1)!.together === true && raw[i + 1]?.do === "turn_on") group.push(raw[++i]!);
    if (group.length === 1) {
      out.push(group[0]!);
      continue;
    }
    out.push(...group.map(({ part }) => ({ do: "turn_on", part })));
    let past = 0;
    for (const { part, seconds } of group.filter((s) => Number(s.seconds) > 0).sort((a, b) => Number(a.seconds) - Number(b.seconds))) {
      if (Number(seconds) > past) out.push({ do: "wait", seconds: Number((Number(seconds) - past).toFixed(2)) });
      past = Number(seconds);
      out.push({ do: "turn_off", part });
    }
  }
  return out;
}

/** Checks a description from outside. `problems` says, in words that a person or a model can act on, what is wrong. */
export function checkMachine(input: unknown): { machine: Machine; problems: string[] } {
  const problems: string[] = [];
  const raw = isObject(input) ? input : {};
  const board = MACHINE_BOARDS.find((b) => b === raw.board);
  if (!board) problems.push(`board must be one of ${MACHINE_BOARDS.join(", ")}.`);

  const parts: Part[] = [];
  const list = listOf(raw.parts);
  if (list.length > MAX.parts) problems.push(`At most ${MAX.parts} parts.`);
  for (const p of list.slice(0, MAX.parts)) {
    const kind = PART_KINDS.find((k) => k === p.kind);
    const label = plain(p.label, 40) || String(p.kind).replace(/_/g, " ");
    const id = identifier(typeof p.id === "string" && p.id ? p.id : label);
    if (!kind) problems.push(`There is no part of kind "${plain(p.kind, 30)}". Use one of ${PART_KINDS.join(", ")}.`);
    else if (!id || parts.some((other) => other.id === id)) problems.push(`Each part needs its own id: "${id}" is repeated or empty.`);
    else {
      const drives = DRIVES.find((d) => d === (p.drives === "fan" ? "motor" : p.drives));
      const moves = kind === "relay" || kind === "servo";
      if (moves && !drives) problems.push(`Part "${id}" is a ${kind}: say what it drives, one of ${DRIVES.join(", ")}.`);
      parts.push({ id, kind, label, ...(moves && drives && { drives }) });
    }
  }

  const findPart = (v: unknown, roles: string[], where: string): Part | undefined => {
    const id = typeof v === "string" ? identifier(v) : "";
    const part = parts.find((p) => p.id === id);
    if (!part) problems.push(`${where}: there is no part with id "${id}".`);
    else if (!roles.includes(partType(part.kind).role)) problems.push(`${where}: "${id}" is a ${part.kind}, which cannot do that.`);
    else return part;
    return undefined;
  };
  const number = (v: unknown, min: number, max: number, where: string): number => {
    const n = typeof v === "string" ? Number(v) : v;
    if (typeof n === "number" && Number.isFinite(n) && n >= min && n <= max) return n;
    problems.push(`${where} must be a number from ${min} to ${max}.`);
    return min;
  };
  const amount = (v: unknown, where: string): string => {
    const text = typeof v === "number" ? String(v) : typeof v === "string" ? v.trim() : "";
    if (AMOUNT.test(text) && Number(text) > 0) return text;
    problems.push(`${where} must be an amount in text, such as "0.001".`);
    return "0.001";
  };
  /** ETH is the money of the network, not a token. */
  const token = (v: unknown, where: string): { token?: string } => {
    if (v === undefined || v === null || v === "" || (typeof v === "string" && /^eth$/i.test(v))) return {};
    if (typeof v === "string" && TOKEN.test(v)) return { token: v };
    problems.push(`${where}: token must be a symbol such as "USDC" or an address.`);
    return {};
  };
  /** Empty when nobody said it: the owner writes it later. */
  const address = (v: unknown, where: string): string => {
    const text = typeof v === "string" ? v.trim() : "";
    if (!text) return "";
    if (isAddress(text, { strict: false })) return text;
    problems.push(`${where}: "${plain(text, 50)}" is not an address (0x and 40 characters). Leave it empty if you were not told.`);
    return "";
  };

  const rules: Rule[] = [];
  const rawRules = listOf(raw.rules);
  if (rawRules.length === 0) problems.push("A machine needs at least one rule.");
  if (rawRules.length > MAX.rules) problems.push(`At most ${MAX.rules} rules.`);
  rawRules.slice(0, MAX.rules).forEach((r, i) => {
    const here = `Rule ${i + 1}`;
    const when = isObject(r.when) ? r.when : {};
    let trigger: Trigger | undefined;
    switch (when.event) {
      case "paid":
        trigger = { event: "paid", amount: amount(when.amount, `${here}, amount`), ...token(when.token, here) };
        break;
      case "pressed": {
        const part = findPart(when.part, ["event"], here);
        if (part) trigger = { event: "pressed", part: part.id };
        break;
      }
      case "above":
      case "below": {
        const part = findPart(when.part, ["number"], here);
        if (part) trigger = { event: when.event, part: part.id, value: number(when.value, -100, 10_000, `${here}, value`) };
        break;
      }
      case "every":
        trigger = { event: "every", minutes: number(when.minutes, 1, MAX.minutes, `${here}, minutes`) };
        break;
      case "order": {
        const name = ascii(plain(when.name, 32)).toUpperCase().replace(/[^A-Z0-9]+/g, "_").replace(/^_+|_+$/g, "");
        if (name) trigger = { event: "order", name };
        else problems.push(`${here}: an order needs a name, such as "OPEN".`);
        break;
      }
      default:
        problems.push(`${here}: when.event must be paid, pressed, above, below, every or order.`);
    }

    const steps: Step[] = [];
    const rawSteps = untangle(listOf(r.then));
    if (rawSteps.length === 0) problems.push(`${here} does nothing: add a step in "then".`);
    if (rawSteps.length > MAX.steps) problems.push(`${here}: at most ${MAX.steps} steps.`);
    rawSteps.slice(0, MAX.steps).forEach((s, j) => {
      const at = `${here}, step ${j + 1}`;
      const who = plain(s.who, 30);
      switch (s.do) {
        case "turn_on": {
          const part = findPart(s.part, ["output"], at);
          const timed = s.seconds !== undefined && s.seconds !== null && s.seconds !== 0;
          if (part) steps.push({ do: "turn_on", part: part.id, ...(timed && { seconds: number(s.seconds, 0.1, MAX.seconds, `${at}, seconds`) }) });
          break;
        }
        case "turn_off": {
          const part = findPart(s.part, ["output"], at);
          if (part) steps.push({ do: "turn_off", part: part.id });
          break;
        }
        case "wait":
          steps.push({ do: "wait", seconds: number(s.seconds, 0.1, MAX.seconds, `${at}, seconds`) });
          break;
        case "pay":
          steps.push({ do: "pay", to: address(s.to, at), who: who || "Who gets paid", amount: amount(s.amount, `${at}, amount`), ...token(s.token, at) });
          break;
        case "call_contract": {
          let signature = typeof s.function === "string" ? s.function.trim() : "";
          try {
            // As we write it, not as it came: it ends up in a program.
            signature = toFunctionSignature(parseFunctionSignature(signature, "write"));
          } catch (err) {
            problems.push(`${at}: ${err instanceof ValidationError ? err.message : `"${plain(signature, 60)}" is not a function such as "buy(uint256)".`}`);
          }
          const args = Array.isArray(s.args) ? s.args : [];
          if (!/^(?!.*\\u)[\x20-\x7e]{0,300}$/.test(JSON.stringify(args))) problems.push(`${at}: args are too long or have strange characters.`);
          const value = s.value === undefined || s.value === null || s.value === "" || Number(s.value) === 0 ? {} : { value: amount(s.value, `${at}, value`) };
          steps.push({ do: "call_contract", contract: address(s.contract, at), who: who || "The contract", function: signature, args, ...value });
          break;
        }
        case "give_nft": {
          const id = String(s.token_id ?? "").trim();
          if (!/^\d{1,78}$/.test(id)) problems.push(`${at}: token_id must be the number of the item.`);
          steps.push({ do: "give_nft", collection: address(s.collection, at), who: who || "The collection", token_id: id, to: address(s.to, at) });
          break;
        }
        case "record": {
          const part = s.part ? findPart(s.part, ["number"], at) : undefined;
          steps.push({ do: "record", what: ascii(plain(s.what, 32)).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "event", ...(part && { part: part.id }) });
          break;
        }
        default:
          problems.push(`${at}: do must be turn_on, turn_off, wait, pay, call_contract, give_nft or record.`);
      }
    });
    if (trigger) rules.push({ when: trigger, then: steps });
  });

  const charged = rules.flatMap((r) => (r.when.event === "paid" ? [(r.when.token ?? "ETH").toUpperCase()] : []));
  if (new Set(charged).size < charged.length) problems.push("Only one price for each kind of money: a wallet cannot tell what each payment was for. Use another board for the other price.");
  const starts = rules.flatMap((r) => (r.when.event === "pressed" ? [r.when.part] : r.when.event === "order" ? [r.when.name] : []));
  for (const s of new Set(starts.filter((s, i) => starts.indexOf(s) !== i))) problems.push(`Two rules start with "${s}": put all their steps in one rule.`);
  for (const p of parts) {
    if (!rules.some((r) => JSON.stringify(r).includes(`"part":"${p.id}"`))) problems.push(`Part "${p.id}" is never used: use it in a rule or remove it.`);
  }
  if (board) {
    const need = (kind: "analog" | "digital") => parts.flatMap((p) => partType(p.kind).pins).filter((pin) => (pin === "analog") === (kind === "analog")).length;
    const { name, analog, digital } = BOARD_PINS[board];
    if (need("analog") > analog.length) {
      problems.push(
        analog.length === 0
          ? `A ${name} cannot read ${parts.filter((p) => (partType(p.kind).pins as readonly string[]).includes("analog")).map((p) => p.kind).join(" or ")} sensors by itself: use an ESP32.`
          : `A ${name} can read only ${analog.length} of those sensors (temperature, moisture, brightness): use an ESP32.`
      );
    }
    if (need("digital") > digital.length) problems.push(`Too many parts for the pins of a ${name}: use an ESP32 or fewer parts.`);
    if (board === "ARDUINO" && parts.some((p) => p.kind === "coin_slot")) problems.push("An Arduino misses coins while it talks to its Wi-Fi module: use an ESP32 for a coin slot.");
  }
  const machine: Machine = { title: plain(raw.title, 60) || "My machine", board: board ?? "ESP32", parts, rules };
  // The assistant reads it whole each time, and a board has to hold its program.
  if (JSON.stringify(machine).length > MAX.letters) problems.push("This machine is too long: use fewer rules or steps.");
  return { machine, problems };
}

const money = (amount: string, token?: string) => `${amount} ${!token ? "ETH" : token.startsWith("0x") ? "of a token" : token}`;

/** Each rule in one sentence, for people. */
export function describeRules(machine: Machine): Array<{ when: string; then: string[] }> {
  const label = (id: string) => machine.parts.find((p) => p.id === id)!.label;
  const type = (id: string) => partType(machine.parts.find((p) => p.id === id)!.kind);
  return machine.rules.map(({ when, then }) => ({
    when:
      when.event === "paid" ? `When someone pays ${money(when.amount, when.token)}`
      : when.event === "pressed" ? `When ${label(when.part)} ${type(when.part).event}`
      : when.event === "every" ? `Every ${when.minutes === 1 ? "minute" : `${when.minutes} minutes`}`
      : when.event === "order" ? `When you send the order ${when.name}`
      : `When ${label(when.part)} goes ${when.event} ${when.value} ${type(when.part).unit}`,
    then: then.map((s) => {
      switch (s.do) {
        case "turn_on": return `turn on ${label(s.part)}${s.seconds ? ` for ${s.seconds} s` : ""}`;
        case "turn_off": return `turn off ${label(s.part)}`;
        case "wait": return `wait ${s.seconds} s`;
        case "pay": return `pay ${money(s.amount, s.token)} to ${s.who}`;
        case "call_contract": return `call ${s.function} of ${s.who}${s.value ? ` with ${s.value} ETH` : ""}`;
        case "give_nft": return `give the NFT ${s.token_id} of ${s.who}`;
        case "record": return `write ${s.part ? label(s.part) : s.what} on Arbitrum`;
      }
    }),
  }));
}
