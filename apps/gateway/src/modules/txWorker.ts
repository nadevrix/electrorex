import { BaseError, type Address, type Hex, type SignedAuthorization } from "viem";
import { PermanentChainError } from "../chain/evmAdapter.js";
import type { ChainAdapter, ChainJob, EventAction, OnchainDevice, SigningMode } from "../chain/types.js";
import { KIND_CODES, type EventKind } from "../chain/typedData.js";
import { CHAIN_CONFIGS, parseChainKey, type SupportedChainKey } from "../config/env.js";
import type { DbClient } from "../infra/db.js";
import type { EventStatus } from "./eventProcessor.js";
import { eventToApi, type EventRow } from "./serializers.js";
import { isLinked } from "./wallet.js";

const MAX_ATTEMPTS = 8;
const RETRY_PENDING_SECONDS = 15;
const OLDEST_OF_ITS_DEVICE = `NOT EXISTS (
  SELECT 1 FROM events p
  WHERE p.device_ref = e.device_ref AND p.status IN ('QUEUED', 'SUBMITTED') AND (p.created_at, p.id) < (e.created_at, e.id)
)`;
const RESUBMIT_AFTER_SECONDS = 600;
const CUSTODIAL_DEADLINE_SECONDS = 3600;

interface QueuedEvent extends EventRow {
  attempts: number;
  value_scaled: string;
  decimals: number;
  payload_hash: string;
  call_data: string | null;
  call_value: string;
  edge_signature: string | null;
  edge_deadline: string | null;
  edge_authorization: SignedAuthorization | null;
  submitted_at: Date | null;
  raw_tx: string | null;
  signing_mode: SigningMode;
  encrypted_private_key: string | null;
  owner_address: string;
  wallet_access: "OPEN" | "LINKED_ONLY";
  is_paused: boolean;
}

/** Why an action failed, for its owner to read. The errors of the network carry its address, which may have our key in it. */
function reasonOf(err: unknown): string {
  const message = err instanceof BaseError ? err.shortMessage : err instanceof Error ? err.message : String(err);
  return message.replace(/\b(https?|wss?|postgres(ql)?):\/\/\S+/gi, "the network").slice(0, 500);
}

export type FinalEventHook = (event: ReturnType<typeof eventToApi>, ctx: { userId: string; serverId: string }) => void;

/**
 * Background worker that turns queued events into Arbitrum transactions.
 *
 * - Claims one event at a time with `FOR UPDATE SKIP LOCKED` plus a lease, so several gateway
 *   instances can run it safely.
 * - Keeps per-device order (nonces) by only taking a device's oldest pending event.
 * - Writes the signed transaction down (status SUBMITTED) before it is broadcast. After a restart, or when
 *   the network does not answer, it follows that same transaction instead of sending another one.
 * - An action that must be signed again keeps its number, and the device account takes each number once.
 * - Retries transient failures with backoff; registry rejections fail immediately. An action that may be on
 *   its way is never reported as failed until the network says so.
 */
export class TxWorker {
  private timer: NodeJS.Timeout | null = null;
  private running = false;
  private stopped = false;

  constructor(
    private readonly db: DbClient,
    private readonly chain: ChainAdapter,
    private readonly intervalMs: number,
    private readonly onFinal: FinalEventHook = () => {},
    private readonly log: (msg: string, err?: unknown) => void = () => {},
    /** How long one look at a transaction waits for its confirmation. */
    private readonly receiptWaitMs = 60_000,
    /** After this, an event taken by a gateway that stopped is free again. */
    private readonly lockSeconds = 180
  ) {}

  start(): void {
    if (this.timer) return;
    this.stopped = false;
    this.timer = setInterval(() => void this.drain(), this.intervalMs);
    this.timer.unref?.();
  }

  async stop(): Promise<void> {
    this.stopped = true;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    while (this.running) await new Promise((r) => setTimeout(r, 50));
  }

  kick(): void {
    if (!this.stopped) setImmediate(() => void this.drain());
  }

  /** Processes queued events until none is ready (or `max` were handled). */
  async drain(max = 25): Promise<number> {
    if (this.running) return 0;
    this.running = true;
    let handled = 0;
    try {
      while (handled < max && !this.stopped) {
        const id = await this.claim();
        if (!id) break;
        await this.process(id);
        handled++;
      }
    } catch (err) {
      this.log("worker drain failed", err);
    } finally {
      this.running = false;
    }
    return handled;
  }

  /** Milliseconds until the next event is ready; null when none is waiting. For hosts that do not poll. */
  async nextDueMs(): Promise<number | null> {
    const { rows } = await this.db.query<{ ms: string | null }>(
      `SELECT (1000 * EXTRACT(EPOCH FROM min(GREATEST(e.next_retry_at, COALESCE(e.locked_until, e.next_retry_at))) - now()))::bigint AS ms
       FROM events e
       WHERE e.status IN ('QUEUED', 'SUBMITTED') AND ${OLDEST_OF_ITS_DEVICE}`
    );
    const ms = rows[0]?.ms;
    return ms == null ? null : Math.max(0, Number(ms));
  }

  private async claim(): Promise<string | null> {
    const { rows } = await this.db.query<{ id: string }>(
      `UPDATE events SET locked_until = now() + make_interval(secs => $1)
       WHERE id = (
         SELECT e.id FROM events e
         WHERE e.status IN ('QUEUED', 'SUBMITTED')
           AND e.next_retry_at <= now()
           AND (e.locked_until IS NULL OR e.locked_until < now())
           AND ${OLDEST_OF_ITS_DEVICE}
         ORDER BY e.created_at
         LIMIT 1
         FOR UPDATE SKIP LOCKED
       )
       RETURNING id`,
      [this.lockSeconds]
    );
    return rows[0]?.id ?? null;
  }

  private async load(id: string): Promise<QueuedEvent | null> {
    const { rows } = await this.db.query<QueuedEvent>(
      `SELECT e.*, d.signing_mode, d.encrypted_private_key, d.owner_address, d.wallet_access,
              NOT (d.is_active AND s.is_active) AS is_paused,
              COALESCE(e.edge_authorization, d.edge_authorization) AS edge_authorization
       FROM events e JOIN devices d ON d.id = e.device_ref JOIN servers s ON s.id = d.server_id WHERE e.id = $1`,
      [id]
    );
    return rows[0] ?? null;
  }

  private toJob(ev: QueuedEvent, chain: SupportedChainKey): ChainJob {
    const deadline =
      ev.signing_mode === "EDGE_ECDSA" && ev.edge_deadline
        ? BigInt(ev.edge_deadline)
        : BigInt(Math.floor(Date.now() / 1000) + CUSTODIAL_DEADLINE_SECONDS);
    return {
      chain,
      route: ev.route,
      deviceId: ev.device_id as Hex,
      deviceWallet: ev.device_wallet as Address,
      ownerAddress: ev.owner_address as Address,
      signingMode: ev.signing_mode,
      encryptedPrivateKey: ev.encrypted_private_key,
      action: ev.action as EventAction,
      kind: KIND_CODES[ev.kind as EventKind] ?? KIND_CODES.DEVICE_RECORD,
      subject: ev.subject,
      value: BigInt(ev.value_scaled),
      decimals: ev.decimals,
      unit: ev.unit,
      payloadHash: ev.payload_hash as Hex,
      nonce: BigInt(ev.nonce),
      nonceIsFinal: ev.raw_tx !== null,
      deadline,
      edgeSignature: (ev.edge_signature as Hex | null) ?? null,
      target: (ev.contract_target as Address | null) ?? null,
      callData: (ev.call_data as Hex | null) ?? null,
      callValue: BigInt(ev.call_value),
      openWallet: ev.wallet_access === "OPEN",
      edgeAuthorization: ev.edge_authorization ?? null,
    };
  }

  /** Handles one claimed event. Exposed for tests. */
  async process(id: string): Promise<EventStatus> {
    const ev = await this.load(id);
    if (!ev || (ev.status !== "QUEUED" && ev.status !== "SUBMITTED")) return (ev?.status as EventStatus) ?? "FAILED";
    const chain = parseChainKey(ev.chain);

    try {
      const isLive = this.chain.isLive(chain);
      if (isLive && ev.status === "SUBMITTED" && ev.tx_hash) return await this.resume(ev, chain);
      await this.assertStillAllowed(ev);
      if (!isLive) {
        const signature = await this.chain.signOffchain(this.toJob(ev, chain));
        return await this.finish(ev, "OFFCHAIN_SIGNED", { signature });
      }
      return await this.submit(ev, chain);
    } catch (err) {
      return await this.handleError(ev, err);
    }
  }

  /** The owner may have stopped the board, or closed its wallet, while the action waited for its turn. */
  private async assertStillAllowed(ev: QueuedEvent): Promise<void> {
    if (ev.is_paused) throw new PermanentChainError("The board was paused before this was sent.");
    if (ev.by_owner || ev.wallet_access === "OPEN" || !ev.contract_target) return;
    const call = { target: ev.contract_target as Address, functionName: ev.function_name, callData: (ev.call_data ?? "0x") as Hex };
    if (!(await isLinked(this.db, ev.server_id, call))) {
      throw new PermanentChainError("The owner limited this wallet to its approved contracts before this was sent.");
    }
  }

  private async submit(ev: QueuedEvent, chain: SupportedChainKey): Promise<EventStatus> {
    const job = this.toJob(ev, chain);
    const onchain = await this.chain.getOnchainDevice(chain, job.deviceId);
    this.checkOnchainState(ev, onchain);

    if (job.action === "RECORD_DATA" && onchain?.registered && job.nonce <= onchain.nonce) {
      if (job.signingMode === "EDGE_ECDSA") {
        throw new PermanentChainError(`nonce ${job.nonce} was already used on-chain (current ${onchain.nonce}).`);
      }
      // Custodial: the database fell behind the chain (e.g. restored backup). Re-sign with a fresh nonce.
      job.nonce = onchain.nonce + 1n;
      await this.db.query("UPDATE devices SET last_nonce = GREATEST(last_nonce, $2) WHERE id = $1", [
        ev.device_ref,
        job.nonce.toString(),
      ]);
    }

    const outcome = await this.chain.submit(job, onchain, async ({ txHash, rawTx, signature, nonce }) => {
      await this.db.query(
        `UPDATE events SET status = 'SUBMITTED', tx_hash = $2, explorer_url = $3, signature = $4, nonce = $5, raw_tx = $6,
                submitted_at = now(), error_message = NULL
         WHERE id = $1`,
        [ev.id, txHash, this.chain.explorerTxUrl(chain, txHash), signature, nonce.toString(), rawTx]
      );
      Object.assign(ev, { status: "SUBMITTED", tx_hash: txHash, raw_tx: rawTx, submitted_at: new Date() });
    });
    if (outcome === "prepared") {
      await this.retryLater(ev, 0, null, false);
      return "QUEUED";
    }
    return this.track(ev, chain);
  }

  /** Follows a transaction written down before: by this gateway a moment ago, or by one that stopped. */
  private async resume(ev: QueuedEvent, chain: SupportedChainKey): Promise<EventStatus> {
    if (ev.raw_tx && (await this.chain.waitForReceipt(chain, ev.tx_hash as Hex, 0)).state === "not_found") {
      if ((await this.chain.rebroadcast(chain, ev.tx_hash as Hex, ev.raw_tx as Hex)) === "gone") return this.signAgain(ev);
    }
    return this.track(ev, chain);
  }

  /** The recorded transaction will never be included: make another one with the same number. */
  private async signAgain(ev: QueuedEvent): Promise<EventStatus> {
    await this.db.query("UPDATE events SET status = 'QUEUED' WHERE id = $1", [ev.id]);
    await this.retryLater(ev, 1, "Transaction was dropped; resubmitting", false);
    return "QUEUED";
  }

  private checkOnchainState(ev: QueuedEvent, onchain: OnchainDevice | null): void {
    if (!onchain?.registered) return;
    // A custodial board whose route was used before is given its wallet on-chain when it is sent (chain.submit).
    if (ev.signing_mode === "EDGE_ECDSA" && onchain.signer.toLowerCase() !== ev.device_wallet.toLowerCase()) {
      throw new PermanentChainError("The device signer was rotated on-chain; update the device wallet.");
    }
    if (!onchain.active) throw new PermanentChainError("The device is paused on-chain by its owner.");
  }

  private async track(ev: QueuedEvent, chain: SupportedChainKey): Promise<EventStatus> {
    const outcome = await this.chain.waitForReceipt(chain, ev.tx_hash as Hex, this.receiptWaitMs);
    switch (outcome.state) {
      case "success": {
        const registry = CHAIN_CONFIGS[chain].registryAddress;
        await this.db.query("UPDATE devices SET registered_on = $2 WHERE id = $1 AND registered_on IS DISTINCT FROM $2", [
          ev.device_ref,
          registry,
        ]);
        return this.finish(ev, "TX_CONFIRMED", {});
      }
      case "reverted":
        throw new PermanentChainError(`Transaction ${ev.tx_hash} reverted on-chain.`);
      case "pending":
        await this.retryLater(ev, RETRY_PENDING_SECONDS, null, false);
        return "SUBMITTED";
      case "not_found": {
        // Until then the next look at it broadcasts it again.
        const age = ev.submitted_at ? (Date.now() - new Date(ev.submitted_at).getTime()) / 1000 : Infinity;
        if (age > RESUBMIT_AFTER_SECONDS) return this.signAgain(ev);
        await this.retryLater(ev, RETRY_PENDING_SECONDS, null, false);
        return "SUBMITTED";
      }
    }
  }

  private async handleError(ev: QueuedEvent, err: unknown): Promise<EventStatus> {
    const message = reasonOf(err);
    const mayBeSent = ev.raw_tx !== null;
    if (err instanceof PermanentChainError || (!mayBeSent && ev.attempts + 1 >= MAX_ATTEMPTS)) {
      // The rejection may be because the first transaction did go through.
      const sent = mayBeSent
        ? await this.chain.waitForReceipt(parseChainKey(ev.chain), ev.tx_hash as Hex, 0).catch(() => null)
        : { state: "not_found" as const };
      if (sent?.state === "success") return this.finish(ev, "TX_CONFIRMED", {});
      if (sent && sent.state !== "pending") return this.finish(ev, "FAILED", { error: message });
    }
    this.log(`event ${ev.event_id} attempt ${ev.attempts + 1} failed: ${message}`);
    const backoff = Math.min(600, 5 * (ev.attempts + 1) ** 2);
    await this.retryLater(ev, backoff, message, true);
    return ev.status as EventStatus;
  }

  private async retryLater(ev: QueuedEvent, seconds: number, error: string | null, countAttempt: boolean) {
    await this.db.query(
      `UPDATE events SET next_retry_at = now() + make_interval(secs => $2), locked_until = NULL,
              attempts = attempts + $3, error_message = COALESCE($4, error_message)
       WHERE id = $1`,
      [ev.id, seconds, countAttempt ? 1 : 0, error]
    );
  }

  private async finish(
    ev: QueuedEvent,
    status: Extract<EventStatus, "TX_CONFIRMED" | "OFFCHAIN_SIGNED" | "FAILED">,
    extra: { signature?: Hex; error?: string }
  ): Promise<EventStatus> {
    const { rows } = await this.db.query<EventRow>(
      `UPDATE events SET status = $2, locked_until = NULL,
              signature = COALESCE($3, signature),
              error_message = $4,
              confirmed_at = CASE WHEN $2 = 'TX_CONFIRMED' THEN now() ELSE confirmed_at END
       WHERE id = $1 RETURNING *`,
      [ev.id, status, extra.signature ?? null, extra.error ?? null]
    );
    if (rows[0]) {
      try {
        this.onFinal(eventToApi(rows[0]), { userId: ev.user_id, serverId: ev.server_id });
      } catch (err) {
        this.log("final event hook failed", err);
      }
    }
    return status;
  }
}
