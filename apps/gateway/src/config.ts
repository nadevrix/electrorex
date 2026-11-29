import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";

dotenv.config();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(__dirname, "../../..");

function resolveIdlPath(): string {
  const buildIdl = path.join(REPO_ROOT, "target", "idl", "electrorex.json");
  if (fs.existsSync(buildIdl)) return buildIdl;
  return path.join(REPO_ROOT, "programs", "electrorex", "idl", "electrorex.json");
}

export const config = {
  port: Number(process.env.PORT ?? 4000),
  databaseUrl:
    process.env.DATABASE_URL ?? "postgres://electrorex:electrorex@127.0.0.1:5432/electrorex",
  databaseSsl: process.env.DATABASE_SSL === "true",
  solanaRpcUrl: process.env.SOLANA_RPC_URL ?? "https://api.devnet.solana.com",
  programId: process.env.PROGRAM_ID ?? "27ujw8mnSokksbNTHzNpViYdNw4BzFyS6zzzrT4D1mNv",
  deployerKeypairPath:
    process.env.DEPLOYER_KEYPAIR_PATH ?? path.join(REPO_ROOT, ".secrets", "devnet-deployer.json"),
  feePayerSecretJson: process.env.FEE_PAYER_SECRET_JSON ?? "",
  masterKey: process.env.MASTER_KEY ?? "electrorex-local-master-key-dev",
  sessionSecret: process.env.SESSION_SECRET ?? "electrorex-local-session-secret-dev",
  idlPath: resolveIdlPath(),
  arduinoSdkDir: path.join(REPO_ROOT, "packages", "sdk-arduino"),
  pythonSdkDir: path.join(REPO_ROOT, "packages", "sdk-python"),
  nodeBridgeDir: path.join(REPO_ROOT, "packages", "s1-bridge"),
  nodeSdkDir: path.join(REPO_ROOT, "packages", "sdk-ts"),
};
