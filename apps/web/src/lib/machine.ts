import type { Translate } from "./i18n";

/** What a board does, as data, and everything that comes out of it (apps/gateway/src/machine). */
export interface Part {
  id: string;
  kind: string;
  label: string;
  drives?: string;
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
export interface Machine {
  title: string;
  board: "ESP32" | "ESP8266" | "ARDUINO" | "RASPBERRY_PI";
  parts: Part[];
  rules: Array<{ when: Trigger; then: Step[] }>;
}
export interface MachineView {
  machine: Machine;
  rules: Array<{ when: string; then: string[] }>;
  parts: Array<{ id: string; kind: string; label: string; drives: string | null; buy: string; note: string | null; unit: string | null; wires: Array<{ from: string; to: string; color: string }> }>;
  program: { file: string; language: string; code: string; replace: string[] };
  missing: Array<{ rule: number; step: number; field: "to" | "contract" | "collection"; who: string }>;
}

/** A machine that a board had before. */
export interface EarlierMachine {
  id: string;
  since: string;
  machine: Machine;
  rules: MachineView["rules"];
}

const part = (id: string, kind: string, label: string, drives?: string): Part => ({ id, kind, label, ...(drives && { drives }) });
const on = (id: string, seconds?: number): Step => ({ do: "turn_on", part: id, ...(seconds && { seconds }) });

/** Ready machines to start from. None of them asks the assistant anything. */
export const EXAMPLES: Array<{ id: string; art: "shop" | "dino" | "barrier" | "meter"; name: string; body: string; ask: string; machine: Machine }> = [
  {
    id: "soda",
    art: "shop",
    name: "A vending machine",
    body: "It gets paid and hands over a soda.",
    ask: "A soda machine that takes crypto and coins",
    machine: {
      title: "Soda machine",
      board: "ESP32",
      parts: [part("dispenser", "relay", "Sodas", "dispenser"), part("beep", "buzzer", "Beep"), part("coins", "coin_slot", "Coin slot")],
      rules: [
        { when: { event: "paid", amount: "0.001" }, then: [on("beep", 0.3), on("dispenser", 2)] },
        { when: { event: "pressed", part: "coins" }, then: [on("beep", 0.3), on("dispenser", 2), { do: "record", what: "coin" }] },
      ],
    },
  },
  {
    id: "rex",
    art: "dino",
    name: "A dinosaur that buys its dinner",
    body: "Press the button: it pays the shop and eats.",
    ask: "A dinosaur that buys its own dinner",
    machine: {
      title: "Hungry dinosaur",
      board: "ESP32",
      parts: [part("button", "button", "Dinner button"), part("feeder", "servo", "Dinosaur", "feeder")],
      rules: [{ when: { event: "pressed", part: "button" }, then: [{ do: "pay", to: "", who: "Food shop", amount: "0.0005" }, on("feeder", 4)] }],
    },
  },
  {
    id: "parking",
    art: "barrier",
    name: "A parking lot that charges",
    body: "The barrier goes up when someone pays.",
    ask: "A parking barrier that opens when someone pays",
    machine: {
      title: "Parking",
      board: "ESP32",
      parts: [part("barrier", "servo", "Barrier", "barrier"), part("light", "light", "Light")],
      rules: [
        { when: { event: "paid", amount: "0.002" }, then: [on("light"), on("barrier", 5), { do: "turn_off", part: "light" }] },
        { when: { event: "order", name: "OPEN" }, then: [on("barrier", 5)] },
      ],
    },
  },
  {
    id: "garden",
    art: "meter",
    name: "A garden that waters itself",
    body: "It watches the soil and records it on Arbitrum.",
    ask: "Water my plants when the soil is dry",
    machine: {
      title: "Garden",
      board: "ESP32",
      parts: [part("soil", "moisture", "Soil"), part("pump", "relay", "Water pump", "pump")],
      rules: [{ when: { event: "below", part: "soil", value: 30 }, then: [on("pump", 5), { do: "record", what: "moisture", part: "soil" }] }],
    },
  },
];

/**
 * The same machines in the language of the screen: their names, the labels of their parts and who they pay.
 * That is what is shown, and what is saved when one is chosen. Ids and kinds stay as they are.
 */
export const examplesIn = (t: Translate): typeof EXAMPLES =>
  EXAMPLES.map((e) => ({
    ...e,
    name: t(e.name),
    body: t(e.body),
    ask: t(e.ask),
    machine: {
      ...e.machine,
      title: t(e.machine.title),
      parts: e.machine.parts.map((p) => ({ ...p, label: t(p.label) })),
      rules: e.machine.rules.map((r) => ({ ...r, then: r.then.map((s) => ("who" in s ? { ...s, who: t(s.who) } : s)) })),
    },
  }));
