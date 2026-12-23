import { writeProgram, type Program } from "./program.js";
import { checkMachine, describeRules, type Machine } from "./recipe.js";
import { wire, type WiredPart } from "./wiring.js";

export interface MachineView {
  machine: Machine;
  rules: Array<{ when: string; then: string[] }>;
  parts: WiredPart[];
  program: Program;
  /** Addresses that nobody has written yet: which step, and whose it is. */
  missing: Array<{ rule: number; step: number; field: "to" | "contract" | "collection"; who: string }>;
}

/** Everything that comes out of the description of a machine. */
export function viewMachine(machine: Machine): MachineView {
  const missing: MachineView["missing"] = [];
  machine.rules.forEach((r, rule) =>
    r.then.forEach((s, step) => {
      const add = (field: "to" | "contract" | "collection", value: string, who: string) => void (value || missing.push({ rule, step, field, who }));
      if (s.do === "pay") add("to", s.to, s.who);
      if (s.do === "call_contract") add("contract", s.contract, s.who);
      if (s.do === "give_nft") add("collection", s.collection, s.who), add("to", s.to, "Who receives it");
    })
  );
  return { machine, rules: describeRules(machine), parts: wire(machine), program: writeProgram(machine), missing };
}

export { checkMachine, type Machine };
