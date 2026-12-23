import { createPool, migrateDatabase } from "./infra/db.js";

/** Applies the pending migrations to DATABASE_URL, for the hosts where the gateway has no disk to read them from. */
const pool = createPool();
const client = await pool.connect();
try {
  await migrateDatabase(client, (msg) => console.log(msg));
  console.log("The database is up to date.");
} finally {
  client.release();
  await pool.end();
}
