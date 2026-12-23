// Copies the ABIs consumed by the gateway, SDKs and examples from Hardhat artifacts into abi/.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const contracts = [
  ["src/ElectrorexRegistry.sol", "ElectrorexRegistry"],
  ["src/ElectrorexDeviceAccount.sol", "ElectrorexDeviceAccount"],
  ["src/examples/CoinCredit.sol", "CoinCredit"],
  ["src/examples/DemoStore.sol", "DemoStore"],
];

fs.mkdirSync(path.join(root, "abi"), { recursive: true });
for (const [source, name] of contracts) {
  const artifactPath = path.join(root, "artifacts", source, `${name}.json`);
  if (!fs.existsSync(artifactPath)) {
    throw new Error(`Missing artifact ${artifactPath}. Run 'hardhat compile' first.`);
  }
  const { contractName, abi } = JSON.parse(fs.readFileSync(artifactPath, "utf8"));
  const outPath = path.join(root, "abi", `${name}.json`);
  fs.writeFileSync(outPath, JSON.stringify({ contractName, abi }, null, 2) + "\n");
  console.log(`ABI exported: ${path.relative(root, outPath)}`);
}
