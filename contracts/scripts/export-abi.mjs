import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const artifactPath = path.resolve(
  __dirname,
  "../artifacts/src/ElectrorexRegistry.sol/ElectrorexRegistry.json"
);
const outDir = path.resolve(__dirname, "../abi");
const outPath = path.join(outDir, "ElectrorexRegistry.json");

if (!fs.existsSync(artifactPath)) {
  throw new Error(`Compiled artifact missing at ${artifactPath}. Run 'hardhat compile' first.`);
}

const artifact = JSON.parse(fs.readFileSync(artifactPath, "utf8"));
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(
  outPath,
  JSON.stringify(
    {
      contractName: artifact.contractName,
      abi: artifact.abi,
    },
    null,
    2
  ) + "\n",
  "utf8"
);

console.log(`Exported clean ABI to ${outPath}`);
