import registry from "../../../../contracts/abi/ElectrorexRegistry.json";
import account from "../../../../contracts/abi/ElectrorexDeviceAccount.json";
import arbitrumSepolia from "../../../../contracts/deployments/arbitrumSepolia.json";
import { useBundledFiles } from "../../../gateway/src/config/files.js";

// Migrations are not here: `pnpm deploy:cloudflare` applies them before it publishes.
useBundledFiles({
  "contracts/abi/ElectrorexRegistry.json": JSON.stringify(registry),
  "contracts/abi/ElectrorexDeviceAccount.json": JSON.stringify(account),
  "contracts/deployments/arbitrumSepolia.json": JSON.stringify(arbitrumSepolia),
});
