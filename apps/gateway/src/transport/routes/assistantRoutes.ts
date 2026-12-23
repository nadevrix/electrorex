import type { FastifyInstance, FastifyRequest } from "fastify";
import { answer, type AssistantMessage } from "../../assistant/assistant.js";
import { AiUnavailableError, type Ai } from "../../assistant/model.js";
import { config } from "../../config/env.js";
import type { DbClient } from "../../infra/db.js";
import { checkMachine, viewMachine, type Machine } from "../../machine/index.js";
import { createRequireAuth, HttpError, requireOwner } from "../authMiddleware.js";

const SHOWN = 40;

/** Machines described with data, and the assistant that writes those descriptions (docs/04-platform-api.md). */
export async function registerAssistantRoutes(app: FastifyInstance, { db, ai }: { db: DbClient; ai: Ai | null }): Promise<void> {
  const auth = { preHandler: createRequireAuth(db) };

  // ------------------------------------------------------------------------------------- Machines

  const checked = (body: unknown): Machine => {
    const { machine, problems } = checkMachine(body);
    if (problems.length) throw new HttpError(400, problems.join(" "));
    return machine;
  };

  /** Wires and program of a machine, without saving anything. */
  app.post("/v1/machines/view", auth, async (req) => viewMachine(checked(req.body)));

  app.get("/v1/devices/:id/machine", auth, async (req) => {
    const { rows } = await db.query<{ machine: Machine | null }>("SELECT machine FROM devices WHERE id::text = $1 AND user_id = $2 AND ($3::text IS NULL OR server_id::text = $3)", [
      (req.params as { id: string }).id,
      req.auth!.userId,
      req.auth!.scopedServerId ?? null, // an API key sees its project only
    ]);
    if (!rows[0]) throw new HttpError(404, "Device not found");
    return { view: rows[0].machine && viewMachine(rows[0].machine) };
  });

  app.post("/v1/devices/:id/machine", auth, async (req) => {
    requireOwner(req, "change what a board does");
    const { id } = req.params as { id: string };
    const { rows } = await db.query<{ chip_type: string }>("SELECT chip_type FROM devices WHERE id::text = $1 AND user_id = $2", [id, req.auth!.userId]);
    if (!rows[0]) throw new HttpError(404, "Device not found");
    const chip = rows[0].chip_type === "LINUX" ? "RASPBERRY_PI" : rows[0].chip_type;
    const machine = checked({ ...(req.body as object), board: chip });
    await db.query("UPDATE devices SET machine = $2 WHERE id = $1", [id, JSON.stringify(machine)]);
    return { view: viewMachine(machine) };
  });

  // ------------------------------------------------------------------------------------ Assistant

  const conversation = async (req: FastifyRequest): Promise<AssistantMessage[]> => {
    const { rows } = await db.query<AssistantMessage>(
      `SELECT id::text, role, content, proposal, outcome FROM assistant_messages
       WHERE user_id = $1 AND NOT hidden ORDER BY id DESC LIMIT ${SHOWN}`,
      [req.auth!.userId]
    );
    return rows.reverse();
  };

  app.get("/v1/assistant", auth, async (req) => {
    requireOwner(req, "talk to the assistant");
    return { available: ai !== null, messages: await conversation(req) };
  });

  app.post("/v1/assistant", auth, async (req) => {
    requireOwner(req, "talk to the assistant");
    if (!ai) throw new HttpError(503, "This server has no assistant. Everything else works.");
    const { userId } = req.auth!;
    const body = (req.body ?? {}) as { message?: unknown; board?: unknown };
    const message = typeof body.message === "string" ? body.message.trim() : "";
    if (!message || message.length > 1000) throw new HttpError(400, "Write a message of up to 1000 characters.");
    const { rows } = await db.query<{ n: string }>(
      "SELECT count(*) AS n FROM assistant_messages WHERE user_id = $1 AND role = 'user' AND created_at > now() - interval '24 hours'",
      [userId]
    );
    if (Number(rows[0]!.n) >= config.assistantMessagesPerDay) throw new HttpError(429, "That is all for today: you can write to Rex again tomorrow. Everything else works.");

    const history = await conversation(req);
    let result;
    try {
      result = await answer({ db, ai, userId, history, message, ...(typeof body.board === "string" && { openBoardId: body.board }) });
    } catch (err) {
      if (!(err instanceof AiUnavailableError)) throw err;
      req.log.error({ err: err.message }, "assistant");
      throw new HttpError(503, err.usedUp ? "Rex has used up the free answers of today. It comes back tomorrow. Until then, start from one of the ready ideas in Add a board: they work without it." : "Rex did not answer. Try again in a moment.");
    }
    // Both together: a question without its answer would confuse the next one.
    const { rows: saved } = await db.query<AssistantMessage>(
      `INSERT INTO assistant_messages (user_id, role, content, proposal)
       VALUES ($1, 'user', $2, NULL), ($1, 'assistant', $3, $4)
       RETURNING id::text, role, content, proposal, outcome`,
      [userId, message, result.content, result.proposal && JSON.stringify(result.proposal)]
    );
    return { messages: saved.sort((a, b) => Number(a.id) - Number(b.id)) };
  });

  /** What the person did with a proposal, so that it is remembered. */
  app.post("/v1/assistant/:id/outcome", auth, async (req) => {
    requireOwner(req, "talk to the assistant");
    const { outcome } = (req.body ?? {}) as { outcome?: unknown };
    if (outcome !== "done" && outcome !== "dismissed") throw new HttpError(400, "outcome must be done or dismissed.");
    const { rowCount } = await db.query("UPDATE assistant_messages SET outcome = $3 WHERE id::text = $1 AND user_id = $2 AND proposal IS NOT NULL", [(req.params as { id: string }).id, req.auth!.userId, outcome]);
    if (!rowCount) throw new HttpError(404, "Message not found");
    return { ok: true };
  });

  app.delete("/v1/assistant", auth, async (req) => {
    requireOwner(req, "talk to the assistant");
    await db.query("UPDATE assistant_messages SET hidden = true WHERE user_id = $1", [req.auth!.userId]);
    return { ok: true };
  });
}
