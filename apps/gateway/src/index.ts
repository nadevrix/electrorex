import { buildGatewayApp } from "./app.js";
import { config } from "./config/env.js";
import { createPool, migrateDatabase, type DbClient } from "./infra/db.js";
import { createPgliteDb } from "./infra/pglite.js";

async function openDatabase(): Promise<{ db: DbClient; close: () => Promise<void> }> {
  if (config.databaseUrl.startsWith("pglite://")) {
    if (config.isProduction) throw new Error("pglite:// is for local development only; use a real Postgres in production.");
    const db = await createPgliteDb(config.databaseUrl);
    await migrateDatabase(db, (msg) => console.log(msg));
    return { db, close: () => db.close() };
  }
  const pool = createPool();
  const client = await pool.connect();
  try {
    await migrateDatabase(client, (msg) => console.log(msg));
  } finally {
    client.release();
  }
  return { db: pool, close: () => pool.end() };
}

async function main(): Promise<void> {
  const database = await openDatabase();
  const { app, chain, worker } = await buildGatewayApp({ db: database.db, logger: true });
  const status = chain.status(config.defaultChain);
  if (!status.liveEnabled) {
    app.log.warn(
      `Off-chain mode on ${status.name}: set RELAYER_PRIVATE_KEY and deploy the contracts to send real transactions.`
    );
  }

  await app.listen({ port: config.port, host: config.host });
  worker.start();
  app.log.info(
    { chain: status.chain, registry: status.registryAddress, relayer: status.relayerAddress, live: status.liveEnabled },
    "Electrorex gateway ready"
  );

  let closing = false;
  const shutdown = async (signal: string) => {
    if (closing) return;
    closing = true;
    app.log.info(`${signal} received, shutting down`);
    const force = setTimeout(() => process.exit(1), 15_000);
    force.unref();
    await app.close();
    await database.close();
    process.exit(0);
  };
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("SIGINT", () => void shutdown("SIGINT"));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
