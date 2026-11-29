import type { FastifyInstance } from "fastify";
import { config } from "../../config/env.js";
import { hashPassword, signSessionToken, verifyPassword } from "../../infra/crypto.js";
import type { DbClient } from "../../infra/db.js";
import { createRequireAuth } from "../authMiddleware.js";

function normalizeUsername(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, "")
    .slice(0, 24);
}

export async function registerAuthRoutes(app: FastifyInstance, db: DbClient): Promise<void> {
  const requireAuth = createRequireAuth(db);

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

    const existing = await db.query("SELECT id FROM users WHERE username = $1", [username]);
    if (existing.rows.length > 0) {
      return reply.code(409).send({ error: "Ese usuario ya existe." });
    }

    const passwordHash = hashPassword(password);
    const { rows } = await db.query<{ id: string; username: string }>(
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

    const { rows } = await db.query<{
      id: string;
      username: string;
      password_hash: string;
    }>("SELECT id, username, password_hash FROM users WHERE username = $1", [username]);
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
