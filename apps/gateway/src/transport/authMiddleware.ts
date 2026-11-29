import type { FastifyReply, FastifyRequest } from "fastify";
import { config } from "../config/env.js";
import { sha256Hex, verifySessionToken } from "../infra/crypto.js";
import type { DbClient } from "../infra/db.js";

export interface AuthContext {
  userId: string;
  username: string;
  scopedServerId?: string;
  scopedServerSlug?: string;
}

declare module "fastify" {
  interface FastifyRequest {
    auth?: AuthContext;
  }
}

export function extractBearer(req: FastifyRequest): string | null {
  const auth = req.headers.authorization;
  if (!auth) return null;
  if (auth.startsWith("Bearer ")) return auth.slice(7).trim();
  return null;
}

export function createRequireAuth(db: DbClient) {
  return async function requireAuth(
    req: FastifyRequest,
    reply: FastifyReply
  ): Promise<void> {
    const token = extractBearer(req);
    if (!token) {
      return reply.code(401).send({ error: "Missing authorization token" });
    }

    if (token.startsWith("erx_live_")) {
      const keyHash = sha256Hex(token);
      const { rows } = await db.query<{
        user_id: string;
        server_id: string;
        server_slug: string;
        username: string;
      }>(
        `SELECT ak.user_id, ak.server_id, s.slug AS server_slug, u.username
         FROM api_keys ak
         JOIN users u ON u.id = ak.user_id
         JOIN servers s ON s.id = ak.server_id
         WHERE ak.key_hash = $1 AND ak.revoked_at IS NULL`,
        [keyHash]
      );
      if (rows[0]) {
        void db
          .query("UPDATE api_keys SET last_used_at = now() WHERE key_hash = $1", [keyHash])
          .catch(() => {});
        req.auth = {
          userId: rows[0].user_id,
          username: rows[0].username,
          scopedServerId: rows[0].server_id,
          scopedServerSlug: rows[0].server_slug,
        };
        return;
      }
      return reply.code(401).send({ error: "Invalid or revoked API key" });
    }

    const claims = verifySessionToken(token, config.sessionSecret);
    if (!claims) {
      return reply.code(401).send({ error: "Invalid or expired session token" });
    }

    const { rows } = await db.query<{ id: string; username: string }>(
      "SELECT id, username FROM users WHERE id = $1",
      [claims.userId]
    );
    if (!rows[0]) {
      return reply.code(401).send({ error: "User account no longer exists" });
    }
    req.auth = { userId: rows[0].id, username: rows[0].username };
  };
}
