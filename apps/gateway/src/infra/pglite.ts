import fs from "node:fs";
import path from "node:path";
import v8 from "node:v8";
import vm from "node:vm";
import { REPO_ROOT } from "../config/files.js";
import type { DbClient } from "./db.js";

/**
 * Starting PGlite leaves hundreds of MB that Node does not see as its own, so it would never collect them.
 * Without this, a computer with little memory closes the server.
 */
function releaseMemory(): void {
  v8.setFlagsFromString("--expose-gc");
  (vm.runInNewContext("gc") as () => void)();
}

/**
 * Embedded Postgres (PGlite) for zero-setup local development and tests:
 *   DATABASE_URL=pglite://memory        (in memory)
 *   DATABASE_URL=pglite://./.data/db    (persisted in a directory)
 * Not intended for production: use a real Postgres (e.g. Neon) there.
 */
export async function createPgliteDb(url: string): Promise<DbClient & { close(): Promise<void> }> {
  const { PGlite } = await import("@electric-sql/pglite");
  const location = url.replace(/^pglite:\/\//, "");
  let dataDir: string | undefined;
  if (location !== "memory" && location !== "") {
    // Relative paths are resolved from the repository root.
    dataDir = path.resolve(REPO_ROOT, location);
    fs.mkdirSync(path.dirname(dataDir), { recursive: true });
  }
  const pg = new PGlite(dataDir, {
    parsers: { 20: (v: string) => v }, // BIGINT as string, like node-postgres
    startParams: [...PGlite.defaultStartParams, "-c", "shared_buffers=8MB"], // the default takes 128 MB
  });
  await pg.waitReady;
  releaseMemory();
  return {
    async query<T>(text: string, params?: unknown[]) {
      if (!params || params.length === 0) {
        const results = await pg.exec(text);
        const last = results[results.length - 1];
        return { rows: (last?.rows ?? []) as T[], rowCount: last?.affectedRows ?? last?.rows.length ?? 0 };
      }
      const res = await pg.query<T>(text, params);
      return { rows: res.rows, rowCount: res.affectedRows ?? res.rows.length };
    },
    close: () => pg.close(),
  };
}
