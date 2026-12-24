import pg from "pg";
import { config } from "../config/env.js";
import { listRepoFiles, readRepoFile } from "../config/files.js";

export interface QueryResult<T> {
  rows: T[];
  rowCount: number | null;
}

/** Minimal database interface: satisfied by a pg Pool, a pg client and PGlite (tests). */
export interface DbClient {
  query<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<QueryResult<T>>;
}

// BIGINT and NUMERIC come back as strings: keep them exact.
pg.types.setTypeParser(pg.types.builtins.INT8, (v) => v);

type PoolOptions = Pick<pg.PoolConfig, "max" | "idleTimeoutMillis" | "stream">;

export function createPool({ max = 10, idleTimeoutMillis = 30_000, stream }: PoolOptions = {}): pg.Pool {
  const local = /@(localhost|127\.0\.0\.1|\[::1\])[:/]/.test(config.databaseUrl);
  const ssl = config.databaseSsl ?? !local;
  const pool = new pg.Pool({
    connectionString: config.databaseUrl,
    ssl: ssl ? { rejectUnauthorized: true } : false,
    max,
    idleTimeoutMillis,
    ...(stream && { stream }),
    connectionTimeoutMillis: 10_000,
  });
  // The database may close a connection that is waiting. Without a listener, that error would stop the server.
  pool.on("error", (err) => console.warn("idle database connection closed:", err.message));
  return pool;
}

const MIGRATIONS_DIR = "apps/gateway/migrations";

/**
 * Applies pending SQL files from migrations/ in lexical order, each in its own transaction,
 * recording them in schema_migrations. Safe to run on every boot and from several instances
 * (guarded by a Postgres advisory lock).
 *
 * `db` must be a single connection (a checked-out pool client), not a pool.
 */
export async function migrateDatabase(db: DbClient, log: (msg: string) => void = () => {}): Promise<void> {
  await db.query("SELECT pg_advisory_lock(727001)");
  try {
    await db.query(
      "CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())"
    );
    const applied = new Set(
      (await db.query<{ name: string }>("SELECT name FROM schema_migrations")).rows.map((r) => r.name)
    );

    const files = listRepoFiles(MIGRATIONS_DIR)
      .filter((f) => /^\d+_.+\.sql$/.test(f))
      .sort();
    for (const file of files) {
      if (applied.has(file)) continue;
      const sql = readRepoFile(`${MIGRATIONS_DIR}/${file}`)!;
      await db.query("BEGIN");
      try {
        await db.query(sql);
        await db.query("INSERT INTO schema_migrations (name) VALUES ($1)", [file]);
        await db.query("COMMIT");
        log(`Applied migration ${file}`);
      } catch (err) {
        await db.query("ROLLBACK");
        throw new Error(`Migration ${file} failed: ${(err as Error).message}`);
      }
    }
  } finally {
    await db.query("SELECT pg_advisory_unlock(727001)");
  }
}
