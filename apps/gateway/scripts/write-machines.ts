/** Writes the programs of the sample machines, to compile them with arduino-cli: <folder>/<board>_<n>/<board>_<n>.ino */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { checkMachine, viewMachine } from "../src/machine/index.js";
import { MACHINE_BOARDS } from "../src/machine/parts.js";
import { sampleMachines } from "../test/machines.js";

const folder = process.argv[2];
if (!folder) throw new Error("Say in which folder");
for (const board of MACHINE_BOARDS) {
  sampleMachines(board).forEach((sample, i) => {
    const { machine, problems } = checkMachine(sample);
    if (problems.length) throw new Error(`${sample.title} on ${board}: ${problems.join(" ")}`);
    const { program } = viewMachine(machine);
    const name = `${board}_${i}`;
    mkdirSync(join(folder, name), { recursive: true });
    const code = program.code.replace("{{SERVER}}", "https://electrorex.pages.dev").replace("{{ROUTE}}", "me/shop/board").replace("{{SECRET}}", "sec_live_0123456789");
    writeFileSync(join(folder, name, program.language === "python" ? "board.py" : `${name}.ino`), code);
  });
}
