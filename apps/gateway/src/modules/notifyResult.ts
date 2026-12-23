import type { DbClient } from "../infra/db.js";
import type { LiveBoards } from "../transport/liveBoards.js";
import type { FinalEventHook } from "./txWorker.js";
import { dispatchWebhooks } from "./webhookDispatcher.js";

/** Tells the board, over its live connection, and the webhooks of its project how an action ended. */
export function notifyResult(db: DbClient, ws: LiveBoards): FinalEventHook {
  return (event, ctx) => {
    ws.send(event.route, {
      t: "TX_RESULT",
      id: event.event_id,
      route: event.route,
      status: event.status,
      tx: event.tx_hash,
      explorer_url: event.explorer_url,
      error: event.error_message ?? undefined,
    });
    dispatchWebhooks(db, {
      userId: ctx.userId,
      serverId: ctx.serverId,
      serverSlug: event.server_slug,
      route: event.route,
      event: event.status === "TX_CONFIRMED" ? "event.confirmed" : event.status === "FAILED" ? "event.failed" : "event.signed",
      data: event,
    });
  };
}
