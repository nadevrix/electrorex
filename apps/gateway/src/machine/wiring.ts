import { BOARD_PINS, partType, type PartKind } from "./parts.js";
import type { Machine } from "./recipe.js";

export type WireColor = "red" | "black" | "orange" | "yellow" | "green" | "blue" | "white" | "violet" | "brown";
const SIGNALS: WireColor[] = ["yellow", "green", "blue", "orange", "white", "violet", "brown"];

export interface WiredPart {
  id: string;
  kind: PartKind;
  label: string;
  drives: string | null;
  buy: string;
  note: string | null;
  unit: string | null;
  /** Pins as the program names them, in the order of its type. */
  pins: string[];
  wires: Array<{ from: string; to: string; color: WireColor }>;
}

/** Gives each part its pins. The same machine always gets the same ones, so its wires never move. */
export function wire(machine: Machine): WiredPart[] {
  const { digital, analog, label, supply } = BOARD_PINS[machine.board];
  const free = { digital: [...digital], analog: [...analog] };
  let color = 0;
  return machine.parts.map((part) => {
    const type = partType(part.kind);
    const pins = type.pins.map((need) => (need === "analog" ? free.analog : free.digital).shift()!);
    const colors = pins.map(() => SIGNALS[color++ % SIGNALS.length]!);
    return {
      id: part.id,
      kind: part.kind,
      label: part.label,
      drives: part.drives ?? null,
      buy: type.buy,
      note: type.note ?? null,
      unit: type.unit ?? null,
      pins,
      wires: type.wires.map(([from, to]) =>
        typeof to === "number"
          ? { from, to: label(pins[to]!), color: colors[to]! }
          : { from, to: supply[to], color: to === "GND" ? "black" : "red" }
      ),
    };
  });
}
