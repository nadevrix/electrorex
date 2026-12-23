import type { FastifyReply, FastifyRequest } from "fastify";
import { config } from "../config/env.js";
import { sha256Hex, verifySessionToken } from "../infra/crypto.js";
import type { DbClient } from "../infra/db.js";

export interface AuthContext {
  userId: string;
  username: string;
  /** Set for API-key requests: the only server the key may access. */
  scopedServerId?: string;
  scopedServerSlug?: string;
}

declare module "fastify" {
  interface FastifyRequest {
    auth?: AuthContext;
    rawBody?: string;
  }
}

export class HttpError extends Error {
  /** These messages are written for the person who reads them, also when the fault is ours. */
  readonly expose = true;
  constructor(readonly statusCode: number, message: string) {
    super(message);
  }
}

/** Owner session (not an API key). */
export function isOwnerSession(req: FastifyRequest): boolean {
  return Boolean(req.auth && !req.auth.scopedServerId);
}

export function requireOwner(req: FastifyRequest, what: string): void {
  if (!isOwnerSession(req)) throw new HttpError(403, `Only the account owner can ${what}; API keys cannot.`);
}

export function createRequireAuth(db: DbClient) {
  return async function requireAuth(req: FastifyRequest, reply: FastifyReply): Promise<void> {
    const header = req.headers.authorization;
    const token = header?.startsWith("Bearer ") ? header.slice(7).trim() : null;
    if (!token) {
      return reply.code(401).send({ error: "Missing Authorization: Bearer <token>" });
    }

    if (token.startsWith("erx_live_")) {
      const keyHash = sha256Hex(token);
      const { rows } = await db.query<{ user_id: string; server_id: string; server_slug: string; username: string }>(
        `SELECT ak.user_id, ak.server_id, s.slug AS server_slug, u.username
         FROM api_keys ak JOIN users u ON u.id = ak.user_id JOIN servers s ON s.id = ak.server_id
         WHERE ak.key_hash = $1 AND ak.revoked_at IS NULL`,
        [keyHash]
      );
      const key = rows[0];
      if (!key) return reply.code(401).send({ error: "Invalid or revoked API key" });
      void db.query("UPDATE api_keys SET last_used_at = now() WHERE key_hash = $1", [keyHash]).catch(() => {});
      req.auth = { userId: key.user_id, username: key.username, scopedServerId: key.server_id, scopedServerSlug: key.server_slug };
      return;
    }

    const claims = verifySessionToken(token, config.sessionSecret);
    if (!claims) return reply.code(401).send({ error: "Session expired or invalid; sign in again" });
    const { rows } = await db.query<{ id: string; username: string }>("SELECT id, username FROM users WHERE id = $1", [claims.userId]);
    if (!rows[0]) return reply.code(401).send({ error: "Account no longer exists" });
    req.auth = { userId: rows[0].id, username: rows[0].username };
  };
}
