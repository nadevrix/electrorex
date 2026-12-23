import type { FastifyInstance } from "fastify";
import { config } from "../../config/env.js";
import { hashPassword, signSessionToken, verifyPassword } from "../../infra/crypto.js";
import type { DbClient } from "../../infra/db.js";
import { createRequireAuth } from "../authMiddleware.js";

const USERNAME_RE = /^[a-z0-9_-]{3,24}$/;
const RESERVED = new Set(["admin", "api", "root", "system", "electrorex", "health", "v1"]);
// A valid hash to compare against when the user does not exist, so timing does not reveal usernames.
let dummyHash: string | null = null;

export async function registerAuthRoutes(app: FastifyInstance, db: DbClient): Promise<void> {
  const requireAuth = createRequireAuth(db);
  const authRateLimit = { rateLimit: { max: config.authRateLimitPerMinute, timeWindow: "1 minute" } };
  const session = (user: { id: string; username: string }) => ({
    token: signSessionToken(user.id, user.username, config.sessionSecret, config.sessionTtlSeconds),
    expiresIn: config.sessionTtlSeconds,
    user,
  });

  app.post("/v1/auth/register", { config: authRateLimit }, async (req, reply) => {
    const body = (req.body ?? {}) as { username?: unknown; password?: unknown };
    const username = typeof body.username === "string" ? body.username.trim().toLowerCase() : "";
    const password = typeof body.password === "string" ? body.password : "";
    if (!USERNAME_RE.test(username) || RESERVED.has(username)) {
      return reply.code(400).send({ error: "Username must be 3-24 characters: lowercase letters, digits, '-' or '_'." });
    }
    if (password.length < 8 || password.length > 128) {
      return reply.code(400).send({ error: "Password must be 8-128 characters long." });
    }
    const { rows } = await db.query<{ id: string; username: string }>(
      "INSERT INTO users (username, password_hash) VALUES ($1, $2) ON CONFLICT (username) DO NOTHING RETURNING id, username",
      [username, hashPassword(password)]
    );
    if (!rows[0]) return reply.code(409).send({ error: "That username is already taken." });
    return reply.code(201).send(session(rows[0]));
  });

  app.post("/v1/auth/login", { config: authRateLimit }, async (req, reply) => {
    const body = (req.body ?? {}) as { username?: unknown; password?: unknown };
    const username = typeof body.username === "string" ? body.username.trim().toLowerCase() : "";
    const password = typeof body.password === "string" ? body.password : "";
    const { rows } = await db.query<{ id: string; username: string; password_hash: string }>(
      "SELECT id, username, password_hash FROM users WHERE username = $1",
      [username]
    );
    const user = rows[0];
    const valid = verifyPassword(password, user?.password_hash ?? (dummyHash ??= hashPassword("electrorex-timing-equalizer")));
    if (!user || !valid) return reply.code(401).send({ error: "Wrong username or password." });
    return session({ id: user.id, username: user.username });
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
