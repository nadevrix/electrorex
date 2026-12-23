import fs from "node:fs";
import archiver from "archiver";
import type { FastifyInstance } from "fastify";
import { SDK_ZIPS } from "../../modules/sdkZips.js";
import { HttpError } from "../authMiddleware.js";

/** The SDK downloads, zipped from the repository. */
export async function registerSdkRoutes(app: FastifyInstance): Promise<void> {
  for (const zip of SDK_ZIPS) {
    for (const name of zip.urls) {
      app.get(`/v1/sdk/${name}`, (_req, reply) => {
        if (zip.folders.some((f) => !fs.existsSync(f.dir))) throw new HttpError(404, "SDK not found");
        reply.header("Content-Type", "application/zip");
        reply.header("Content-Disposition", `attachment; filename="${zip.filename}"`);
        return reply.send(zipFolders(zip.folders));
      });
    }
  }
}

export function zipFolders(folders: Array<{ dir: string; prefix: string }>): archiver.Archiver {
  const archive = archiver("zip", { zlib: { level: 9 } });
  const ignore = ["node_modules/**", "dist/**", "**/__pycache__/**", "**/*.pyc", "test/host/build/**", ".venv/**"];
  for (const f of folders) archive.glob("**/*", { cwd: f.dir, ignore, dot: false }, { prefix: f.prefix });
  void archive.finalize();
  return archive;
}
