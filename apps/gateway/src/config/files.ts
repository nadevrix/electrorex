import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/**
 * The files of the repository that the gateway reads: ABIs, deployed addresses and migrations. Where there is
 * no disk (apps/cloudflare) they travel inside the program and are given here before anything else is loaded.
 */
let bundled: Record<string, string> | null = null;

const here = typeof import.meta.url === "string" && import.meta.url.startsWith("file:") ? fileURLToPath(import.meta.url) : "/";
/** Monorepo root (works from both src/ and dist/). */
export const REPO_ROOT = path.resolve(path.dirname(here), "../../../..");

export function useBundledFiles(files: Record<string, string>): void {
  bundled = files;
}

export const hasDisk = () => bundled === null;

/** Text of a file, by its path from the root of the repository; null when it does not exist. */
export function readRepoFile(file: string): string | null {
  if (bundled) return bundled[file] ?? null;
  const full = path.join(REPO_ROOT, file);
  return fs.existsSync(full) ? fs.readFileSync(full, "utf8") : null;
}

/** Names of the files directly inside a folder of the repository. */
export function listRepoFiles(dir: string): string[] {
  if (!bundled) return fs.readdirSync(path.join(REPO_ROOT, dir));
  return Object.keys(bundled).filter((f) => path.posix.dirname(f) === dir).map((f) => path.posix.basename(f));
}
