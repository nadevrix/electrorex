import { buildGatewayApp } from "./app.js";
import { config } from "./config/env.js";
import { createPool, migrateDatabase } from "./infra/db.js";

async function start() {
  const pool = createPool();
  await migrateDatabase(pool);

  const { app, chain, worker } = await buildGatewayApp({ db: pool, logger: true });
  worker.start();

  const status = chain.getChainStatus(config.defaultChain);
  await app.listen({ port: config.port, host: "0.0.0.0" });
  console.log(
    `Electrorex Gateway v2 listening on http://0.0.0.0:${config.port} (chain=${status.chain}, live=${status.liveEnabled})`
  );
}

start().catch((err) => {
  console.error(err);
  process.exit(1);
});
