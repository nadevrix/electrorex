import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { config } from "../config.js";
import {
  hashPassword,
  sha256Hex,
  signSessionToken,
  verifyPassword,
  verifySessionToken,
} from "../crypto.js";
import { pool } from "../db.js";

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

export async function requireAuth(
  req: FastifyRequest,
  reply: FastifyReply
): Promise<void> {
  const token = extractBearer(req);
  if (!token) {
    return reply.code(401).send({ error: "Missing authorization token" });
  }

  if (token.startsWith("erx_live_")) {
    const keyHash = sha256Hex(token);
    const { rows } = await pool.query<{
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
      void pool.query(
        "UPDATE api_keys SET last_used_at = now() WHERE key_hash = $1",
        [keyHash]
      );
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

  const { rows } = await pool.query<{ id: string; username: string }>(
    "SELECT id, username FROM users WHERE id = $1",
    [claims.userId]
  );
  if (!rows[0]) {
    return reply.code(401).send({ error: "User account no longer exists" });
  }
  req.auth = { userId: rows[0].id, username: rows[0].username };
}

function normalizeUsername(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, "")
    .slice(0, 24);
}

export async function registerAuthRoutes(app: FastifyInstance): Promise<void> {
  app.post("/v1/auth/register", async (req, reply) => {
    const body = (req.body ?? {}) as { username?: string; password?: string };
    const username = normalizeUsername(body.username ?? "");
    const password = body.password ?? "";

    if (username.length < 3) {
      return reply.code(400).send({
        error: "El username debe tener al menos 3 caracteres alfanuméricos.",
      });
    }
    if (password.length < 4) {
      return reply.code(400).send({
        error: "La contraseña debe tener al menos 4 caracteres.",
      });
    }

    const existing = await pool.query("SELECT id FROM users WHERE username = $1", [
      username,
    ]);
    if (existing.rows.length > 0) {
      return reply.code(409).send({ error: "Ese usuario ya existe." });
    }

    const passwordHash = hashPassword(password);
    const { rows } = await pool.query<{ id: string; username: string }>(
      "INSERT INTO users (username, password_hash) VALUES ($1, $2) RETURNING id, username",
      [username, passwordHash]
    );
    const user = rows[0];
    const token = signSessionToken(user.id, user.username, config.sessionSecret);
    return reply.code(201).send({
      token,
      user: { id: user.id, username: user.username },
    });
  });

  app.post("/v1/auth/login", async (req, reply) => {
    const body = (req.body ?? {}) as { username?: string; password?: string };
    const username = normalizeUsername(body.username ?? "");
    const password = body.password ?? "";

    const { rows } = await pool.query<{
      id: string;
      username: string;
      password_hash: string;
    }>("SELECT id, username, password_hash FROM users WHERE username = $1", [
      username,
    ]);
    const user = rows[0];
    if (!user || !verifyPassword(password, user.password_hash)) {
      return reply.code(401).send({ error: "Usuario o contraseña incorrectos" });
    }

    const token = signSessionToken(user.id, user.username, config.sessionSecret);
    return {
      token,
      user: { id: user.id, username: user.username },
    };
  });

  app.get("/v1/auth/me", { preHandler: requireAuth }, async (req) => ({
    user: {
      id: req.auth!.userId,
      username: req.auth!.username,
      scopedServerId: req.auth!.scopedServerId ?? null,
      scopedServerSlug: req.auth!.scopedServerSlug ?? null,
    },
  }));
}
