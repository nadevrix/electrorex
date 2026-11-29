import Fastify from "fastify";
import cors from "@fastify/cors";
import websocket from "@fastify/websocket";
import { config } from "./config.js";
import { migrateDatabase } from "./db.js";
import { SolanaService } from "./solana.js";
import { registerAuthRoutes } from "./routes/auth.js";
import { registerHardwareRoutes } from "./routes/hardware.js";
import { registerPlatformRoutes } from "./routes/platform.js";

async function start() {
  await migrateDatabase();
  const app = Fastify({ logger: true });

  await app.register(cors, {
    origin: true,
    credentials: true,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  });
  await app.register(websocket);

  const solana = new SolanaService();

  await registerAuthRoutes(app);
  await registerHardwareRoutes(app, solana);
  await registerPlatformRoutes(app, solana);

  await app.listen({ port: config.port, host: "0.0.0.0" });
  app.log.info(
    `Electrorex Gateway running on http://0.0.0.0:${config.port} (PostgreSQL + Solana Program ${solana.programId.toBase58()})`
  );
}

start().catch((err) => {
  console.error(err);
  process.exit(1);
});
