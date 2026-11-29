import crypto from "node:crypto";
import type { DbClient } from "../infra/db.js";

export function sanitizeSlug(raw: string, fallback: string): string {
  const clean = raw
    .trim()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 24);
  return clean || fallback;
}

export async function resolveUniqueSlug(
  db: DbClient,
  table: "servers" | "devices",
  scopeColumn: "user_id" | "server_id",
  scopeId: string,
  base: string
): Promise<string> {
  const { rows } = await db.query<{ slug: string }>(
    `SELECT slug FROM ${table} WHERE ${scopeColumn} = $1`,
    [scopeId]
  );
  const used = new Set(rows.map((r) => r.slug));
  if (!used.has(base)) return base;

  for (let i = 2; i < 1000; i++) {
    const candidate = `${base.slice(0, 20)}-${i}`;
    if (!used.has(candidate)) return candidate;
  }
  return `${base.slice(0, 16)}-${crypto.randomBytes(2).toString("hex")}`;
}
