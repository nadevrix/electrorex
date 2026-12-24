import type { FastifyInstance, FastifyRequest } from "fastify";
import { answer, type AssistantMessage } from "../../assistant/assistant.js";
import { AiUnavailableError, type Ai } from "../../assistant/model.js";
import { config } from "../../config/env.js";
import type { DbClient } from "../../infra/db.js";
import { checkMachine, completes, describeRules, viewMachine, type Machine } from "../../machine/index.js";
import { createRequireAuth, HttpError, requireOwner } from "../authMiddleware.js";

const SHOWN = 40;
const VERSIONS_KEPT = 20;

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
    const { rows: earlier } = await db.query<{ id: string; machine: Machine; since: Date }>(
      `SELECT v.id::text, v.machine, v.since FROM machine_versions v JOIN devices d ON d.id = v.device_ref
       WHERE d.id::text = $1 AND v.machine IS DISTINCT FROM d.machine ORDER BY v.id DESC`,
      [(req.params as { id: string }).id]
    );
    return { view: rows[0].machine && viewMachine(rows[0].machine), earlier: earlier.map((v) => ({ ...v, rules: describeRules(v.machine) })) };
  });

  app.post("/v1/devices/:id/machine", auth, async (req) => {
    requireOwner(req, "change what a board does");
    const { id } = req.params as { id: string };
    const { rows } = await db.query<{ chip_type: string; machine: Machine | null }>("SELECT chip_type, machine FROM devices WHERE id::text = $1 AND user_id = $2", [id, req.auth!.userId]);
    if (!rows[0]) throw new HttpError(404, "Device not found");
    const chip = rows[0].chip_type === "LINUX" ? "RASPBERRY_PI" : rows[0].chip_type;
    const machine = checked({ ...(req.body as object), board: chip });
    // The one it had stays in the list, unless this is the same one with its addresses written.
    const old = rows[0].machine;
    const replaced = old && completes(machine, old) ? JSON.stringify(old) : null;
    await db.query(
      `WITH now AS (UPDATE devices SET machine = $2::jsonb WHERE id = $1::uuid RETURNING id),
            again AS (DELETE FROM machine_versions WHERE device_ref = $1::uuid AND machine IN ($2::jsonb, $3::jsonb))
       INSERT INTO machine_versions (device_ref, machine) SELECT id, $2::jsonb FROM now`,
      [id, JSON.stringify(machine), replaced]
    );
    await db.query(
      `DELETE FROM machine_versions WHERE device_ref = $1::uuid
         AND id NOT IN (SELECT id FROM machine_versions WHERE device_ref = $1::uuid ORDER BY id DESC LIMIT ${VERSIONS_KEPT})`,
      [id]
    );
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

  /** One question at a time for each person: nobody fills the line of the others, nor goes over the limit of the day. */
  const asking = new Set<string>();

  app.post("/v1/assistant", auth, async (req) => {
    requireOwner(req, "talk to the assistant");
    if (!ai) throw new HttpError(503, "This server has no assistant. Everything else works.");
    const { userId } = req.auth!;
    const body = (req.body ?? {}) as { message?: unknown; board?: unknown; machine?: unknown };
    const message = typeof body.message === "string" ? body.message.trim() : "";
    if (!message || message.length > 1000) throw new HttpError(400, "Write a message of up to 1000 characters.");
    if (asking.has(userId)) throw new HttpError(429, "Rex is still answering your last question.");
    asking.add(userId);
    try {
      return await reply(req, userId, message, body);
    } finally {
      asking.delete(userId);
    }
  });

  async function reply(req: FastifyRequest, userId: string, message: string, body: { board?: unknown; machine?: unknown }): Promise<{ messages: AssistantMessage[] }> {
    if (!ai) throw new HttpError(503, "This server has no assistant. Everything else works.");
    const { rows } = await db.query<{ mine: string; everyone: string }>(
      "SELECT count(*) FILTER (WHERE user_id = $1) AS mine, count(*) AS everyone FROM assistant_messages WHERE role = 'user' AND created_at > now() - interval '24 hours'",
      [userId]
    );
    if (Number(rows[0]!.everyone) >= config.assistantMessagesPerDayInAll) throw new HttpError(503, "Rex has answered all it can today. The ready machines work without it.");
    if (Number(rows[0]!.mine) >= config.assistantMessagesPerDay) throw new HttpError(429, "That is all for today: you can write to Rex again tomorrow. Everything else works.");

    let result: Awaited<ReturnType<typeof answer>>;
    try {
      result =
        body.machine !== undefined
          ? // One of the ready machines: the model has nothing to think, and from here on it knows about it.
            { content: "I have this one ready. Try it here, and tell me what you would change.", proposal: { type: "machine", board: null, machine: checked(body.machine) } }
          : await answer({ db, ai, userId, history: await conversation(req), message, ...(typeof body.board === "string" && { openBoardId: body.board }) });
    } catch (err) {
      if (!(err instanceof AiUnavailableError)) throw err;
      req.log.error({ err: err.message }, "assistant");
      throw new HttpError(503, err.usedUp ? "Rex cannot answer for now. The ready machines work without it." : "Rex did not answer. Try again in a moment.");
    }
    // Both together: a question without its answer would confuse the next one.
    const { rows: saved } = await db.query<AssistantMessage>(
      `INSERT INTO assistant_messages (user_id, role, content, proposal)
       VALUES ($1, 'user', $2, NULL), ($1, 'assistant', $3, $4)
       RETURNING id::text, role, content, proposal, outcome`,
      [userId, message, result.content, result.proposal && JSON.stringify(result.proposal)]
    );
    return { messages: saved.sort((a, b) => Number(a.id) - Number(b.id)) };
  }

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
