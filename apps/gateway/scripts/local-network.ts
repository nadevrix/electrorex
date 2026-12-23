/**
 * A complete Electrorex on this computer: a local Hardhat node posing as Arbitrum Sepolia, the contracts, a demo
 * store and the gateway in live mode. Shared by the end-to-end test and by `pnpm dev:local`.
 */
import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createPublicClient, createWalletClient, http, type Abi, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { arbitrumSepolia } from "viem/chains";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");

// Well-known Hardhat development keys (never use them on a real network).
const OPERATOR_KEY = "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80" as Hex;
export const RELAYER_KEY = "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d" as Hex;
export const OWNER_KEY = "0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a" as Hex;

const children: ChildProcess[] = [];
/** Each program leads its own group, so that what it started ends with it. */
export function stopLocalNetwork(): void {
  for (const c of children.splice(0)) {
    if (c.exitCode === null && c.pid) process.kill(-c.pid, "SIGTERM");
  }
}
for (const signal of ["SIGINT", "SIGTERM"] as const) process.once(signal, () => (stopLocalNetwork(), process.exit(1)));

async function portIsOpen(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const s = net.connect(port, "127.0.0.1", () => (s.end(), resolve(true)));
    s.on("error", () => resolve(false));
  });
}

async function waitPort(port: number, timeoutMs = 60_000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await portIsOpen(port)) return;
    const dead = children.find((c) => c.exitCode !== null);
    if (dead) throw new Error(`${dead.spawnargs.slice(0, 3).join(" ")} stopped; see its log`);
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`Port ${port} did not open`);
}

function start(cmd: string, args: string[], cwd: string, env: Record<string, string>, logFile: string): ChildProcess {
  const child = spawn(cmd, args, { cwd, env: { ...process.env, MALLOC_ARENA_MAX: "2", ...env }, stdio: ["ignore", "pipe", "pipe"], detached: true });
  const out = fs.createWriteStream(logFile);
  child.stdout?.on("data", (d) => out.write(d));
  child.stderr?.on("data", (d) => out.write(d));
  children.push(child);
  return child;
}

function artifact(source: string, name: string): { abi: Abi; bytecode: Hex } {
  const file = path.join(ROOT, "contracts", "artifacts", source, `${name}.json`);
  if (!fs.existsSync(file)) throw new Error(`Missing ${file}: run 'pnpm build:contracts' first.`);
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

export async function startLocalNetwork(opts: { rpcPort: number; gatewayPort: number; databaseUrl: string; logDir: string; host?: string; edge?: boolean; gatewayRpcUrl?: string }) {
  for (const port of [opts.rpcPort, opts.gatewayPort]) {
    if (await portIsOpen(port)) throw new Error(`Port ${port} is already in use. Close what is using it and try again.`);
  }
  const rpcUrl = `http://127.0.0.1:${opts.rpcPort}`;
  const bin = (dir: string, name: string) => path.join(ROOT, dir, "node_modules", ".bin", name);

  start(bin("contracts", "hardhat"), ["node", "--chain-id", "421614", "--port", String(opts.rpcPort)], path.join(ROOT, "contracts"), {}, path.join(opts.logDir, "hardhat.log"));
  await waitPort(opts.rpcPort);
  const publicClient = createPublicClient({ chain: arbitrumSepolia, transport: http(rpcUrl) });
  const operator = createWalletClient({ account: privateKeyToAccount(OPERATOR_KEY), chain: arbitrumSepolia, transport: http(rpcUrl) });

  const deploy = async (source: string, name: string, args: unknown[] = []) => {
    const { abi, bytecode } = artifact(source, name);
    const hash = await operator.deployContract({ abi, bytecode, args });
    const receipt = await publicClient.waitForTransactionReceipt({ hash });
    return { address: receipt.contractAddress as Address, abi };
  };
  const registry = await deploy("src/ElectrorexRegistry.sol", "ElectrorexRegistry");
  const accountImpl = await deploy("src/ElectrorexDeviceAccount.sol", "ElectrorexDeviceAccount", [registry.address]);
  const credit = await deploy("src/examples/CoinCredit.sol", "CoinCredit", [operator.account.address]);
  const store = await deploy("src/examples/DemoStore.sol", "DemoStore", [operator.account.address]);

  const settings = {
    NODE_ENV: "development",
    DATABASE_URL: opts.databaseUrl,
    DEFAULT_CHAIN: "arbitrum-sepolia",
    ARBITRUM_SEPOLIA_RPC_URL: opts.gatewayRpcUrl ?? rpcUrl,
    REGISTRY_ADDRESS_ARBITRUM_SEPOLIA: registry.address,
    DEVICE_ACCOUNT_ADDRESS_ARBITRUM_SEPOLIA: accountImpl.address,
    RELAYER_PRIVATE_KEY: RELAYER_KEY,
    PLATFORM_OWNER_PRIVATE_KEY: OWNER_KEY,
  };
  const log = path.join(opts.logDir, "gateway.log");
  let gateway: ChildProcess;
  const startGateway = async () => {
    if (opts.edge) {
      // The same as it runs in Cloudflare, on this computer (apps/cloudflare).
      const dir = path.join(ROOT, "apps", "cloudflare");
      const vars = Object.entries({ ...settings, DATABASE_SSL: "false" });
      fs.writeFileSync(path.join(dir, "gateway", ".dev.vars"), vars.map(([k, v]) => `${k}="${v}"\n`).join(""));
      gateway = start(
        bin("apps/cloudflare", "wrangler"),
        ["pages", "dev", "-c", "wrangler.jsonc", "-c", "../gateway/wrangler.jsonc", "--port", String(opts.gatewayPort), "--persist-to", path.join(opts.logDir, "state")],
        path.join(dir, "pages"),
        { CI: "1", WRANGLER_SEND_METRICS: "false" },
        log
      );
    } else {
      const own = { PORT: String(opts.gatewayPort), HOST: opts.host ?? "127.0.0.1", WORKER_POLL_INTERVAL_MS: "300" };
      gateway = start(process.execPath, ["--import", "tsx", "src/index.ts"], path.join(ROOT, "apps", "gateway"), { ...settings, ...own }, log);
    }
    await waitPort(opts.gatewayPort);
  };
  await startGateway();
  /** Ends it at once, as a crash would. */
  const killGateway = () => {
    children.splice(children.indexOf(gateway), 1);
    process.kill(-gateway.pid!, "SIGKILL");
  };

  const gatewayUrl = `http://127.0.0.1:${opts.gatewayPort}`;
  return { startGateway, killGateway, rpcUrl, gatewayUrl, publicClient, operator, registry, accountImpl, credit, store };
}
