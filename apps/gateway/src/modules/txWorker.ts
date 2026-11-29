import type { ChainAdapter, EventAction, SigningMode } from "../chain/types.js";
import { parseChainKey } from "../config/env.js";
import type { DbClient } from "../infra/db.js";
import { wsRegistry } from "../transport/wsRegistry.js";
import { parseNumericScaled } from "./eventProcessor.js";
import { dispatchServerWebhooks } from "./webhookDispatcher.js";

interface QueuedEventJoin {
  id: string;
  user_id: string;
  server_id: string;
  device_id: string;
  event_id: string;
  route: string;
  server_slug: string;
  device_slug: string;
  device_wallet: string;
  chain: string;
  action: EventAction;
  event_type: string;
  sku: string | null;
  amount_text: string;
  currency: string;
  contract_target: string | null;
  function_name: string | null;
  eip712_signature: string | null;
  payload_hash: string | null;
  nonce: string | number;
  payload: Record<string, unknown>;
  status: "QUEUED" | "TX_CONFIRMED" | "OFFCHAIN_SIGNED" | "FAILED";
  tx_hash: string | null;
  explorer_url: string | null;
  attempts: number;
  signing_mode: SigningMode;
  encrypted_secret_key: string;
  owner_address: string;
  onchain_registered: boolean;
}

const MAX_ATTEMPTS = 5;

export class TxWorker {
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(
    private readonly db: DbClient,
    private readonly chain: ChainAdapter,
    private readonly intervalMs: number
  ) {}

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      void this.drainOnce();
    }, this.intervalMs);
    this.timer.unref?.();
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  kick(): void {
    setImmediate(() => {
      void this.drainOnce();
    });
  }

  async drainOnce(batchSize = 10): Promise<number> {
    if (this.running) return 0;
    this.running = true;
    let processed = 0;

    try {
      for (let i = 0; i < batchSize; i++) {
        const { rows } = await this.db.query<{ id: string }>(
          `SELECT e.id FROM events e
           WHERE e.status = 'QUEUED' AND e.next_retry_at <= now()
             AND NOT EXISTS (
               SELECT 1 FROM events prev
               WHERE prev.device_id = e.device_id
                 AND prev.status = 'QUEUED'
                 AND prev.nonce < e.nonce
             )
           ORDER BY e.created_at ASC
           LIMIT 1`
        );
        const row = rows[0];
        if (!row) break;
        await this.processEventById(row.id);
        processed++;
      }
    } finally {
      this.running = false;
    }
    return processed;
  }

  async processEventById(eventRowId: string): Promise<{
    status: "TX_CONFIRMED" | "OFFCHAIN_SIGNED" | "QUEUED" | "FAILED";
    txHash: string | null;
    explorerUrl: string | null;
  }> {
    const { rows } = await this.db.query<QueuedEventJoin>(
      `SELECT e.*,
              d.signing_mode, d.encrypted_secret_key, d.owner_address, d.onchain_registered
       FROM events e
       JOIN devices d ON d.id = e.device_id
       WHERE e.id = $1`,
      [eventRowId]
    );
    const ev = rows[0];
    if (!ev) {
      return { status: "FAILED", txHash: null, explorerUrl: null };
    }
    if (ev.status === "TX_CONFIRMED" || ev.status === "OFFCHAIN_SIGNED") {
      return {
        status: ev.status,
        txHash: ev.tx_hash,
        explorerUrl: ev.explorer_url,
      };
    }

    const chainKey = parseChainKey(ev.chain);
    const kindByte =
      ev.event_type === "CASH_SALE" ? 0 : ev.event_type === "CONTRACT_CALL" ? 2 : 1;

    let contractCall:
      | {
          target: `0x${string}`;
          abiJson: unknown[];
          functionName: string;
          args: unknown[];
        }
      | undefined;

    if (ev.action === "CALL_CONTRACT" && ev.contract_target && ev.function_name) {
      const cRes = await this.db.query<{ abi_json: unknown[] }>(
        "SELECT abi_json FROM server_contracts WHERE server_id = $1 AND LOWER(contract_address) = LOWER($2)",
        [ev.server_id, ev.contract_target]
      );
      if (!cRes.rows[0]) {
        await this.markFailed(ev.id, "Contrato destino no encontrado en server_contracts");
        return { status: "FAILED", txHash: null, explorerUrl: null };
      }
      const args = Array.isArray(ev.payload?.args) ? (ev.payload.args as unknown[]) : [];
      contractCall = {
        target: ev.contract_target as `0x${string}`,
        abiJson: cRes.rows[0].abi_json,
        functionName: ev.function_name,
        args,
      };
    }

    try {
      const result = await this.chain.submitEvent({
        device: {
          id: ev.device_id,
          route: ev.route,
          slug: ev.device_slug,
          chain: chainKey,
          signing_mode: ev.signing_mode,
          device_wallet: ev.device_wallet,
          encrypted_secret_key: ev.encrypted_secret_key,
          owner_address: ev.owner_address,
          onchain_registered: ev.onchain_registered,
        },
        kind: kindByte,
        action: ev.action,
        subject: ev.sku ?? "evento",
        numericValue: parseNumericScaled(ev.amount_text),
        unit: ev.currency,
        payloadHash: (ev.payload_hash ??
          "0x0000000000000000000000000000000000000000000000000000000000000000") as `0x${string}`,
        nonce: Number(ev.nonce),
        edgeSignature: (ev.eip712_signature ?? undefined) as `0x${string}` | undefined,
        edgeDeadline:
          typeof ev.payload?.edgeDeadline === "number"
            ? (ev.payload.edgeDeadline as number)
            : undefined,
        contractCall,
      });

      await this.db.query(
        `UPDATE events
         SET status = $1, tx_hash = $2, explorer_url = $3, eip712_signature = $4,
             confirmed_at = now(), error_message = NULL
         WHERE id = $5`,
        [result.status, result.txHash, result.explorerUrl, result.signature, ev.id]
      );

      if (result.registeredOnChain && !ev.onchain_registered) {
        await this.db.query("UPDATE devices SET onchain_registered = true WHERE id = $1", [
          ev.device_id,
        ]);
      }

      wsRegistry.pushTxResult(ev.route, {
        eventId: ev.event_id,
        status: result.status,
        txHash: result.txHash,
        deviceWallet: ev.device_wallet,
        explorerUrl: result.explorerUrl,
      });

      void dispatchServerWebhooks(
        this.db,
        ev.user_id,
        ev.server_id,
        ev.route,
        result.status === "TX_CONFIRMED" ? "device.tx_confirmed" : "device.signed",
        {
          event_id: ev.event_id,
          server: ev.server_slug,
          sp: ev.device_slug,
          chain: chainKey,
          action: ev.action,
          kind: ev.event_type,
          subject: ev.sku,
          amount: ev.amount_text,
          unit: ev.currency,
          device_wallet: ev.device_wallet,
          tx_hash: result.txHash,
          explorer_url: result.explorerUrl,
          status: result.status,
          payload: ev.payload,
        }
      );

      return {
        status: result.status,
        txHash: result.txHash,
        explorerUrl: result.explorerUrl,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Error enviando transacción a Arbitrum";
      const nextAttempts = (ev.attempts ?? 0) + 1;
      if (nextAttempts >= MAX_ATTEMPTS) {
        await this.markFailed(ev.id, msg);
        return { status: "FAILED", txHash: null, explorerUrl: null };
      }

      const backoffSeconds = nextAttempts * nextAttempts * 5;
      await this.db.query(
        `UPDATE events
         SET attempts = $1, next_retry_at = now() + ($2 || ' seconds')::interval, error_message = $3
         WHERE id = $4`,
        [nextAttempts, String(backoffSeconds), msg.slice(0, 400), ev.id]
      );
      return { status: "QUEUED", txHash: null, explorerUrl: null };
    }
  }

  private async markFailed(eventRowId: string, msg: string): Promise<void> {
    await this.db.query(
      "UPDATE events SET status = 'FAILED', attempts = attempts + 1, error_message = $1 WHERE id = $2",
      [msg.slice(0, 400), eventRowId]
    );
  }
}
