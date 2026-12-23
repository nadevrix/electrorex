import crypto from "node:crypto";
import {
  decodeFunctionResult,
  encodeFunctionData,
  erc20Abi,
  formatEther,
  formatUnits,
  isAddressEqual,
  parseAbi,
  toFunctionSelector,
  type Abi,
  type AbiFunction,
  type Address,
  type Hex,
} from "viem";
import type { ActivityKind } from "../chain/typedData.js";
import type { ChainAdapter, TokenInfo } from "../chain/types.js";
import { CHAIN_CONFIGS, parseChainKey, type SupportedChainKey } from "../config/env.js";
import type { DbClient } from "../infra/db.js";
import { coerceArgs, parseAddress, parseFunctionSignature, toJsonSafe } from "./abi.js";
import { assertDailyTxLimit, enqueue, findExisting, generateEventId, isWriteFunction, LimitExceededError, type IngestResult } from "./eventProcessor.js";
import { touchDevice, type HardwareDevice } from "./hardwareAuth.js";
import { encodeValue, parseData, parseEventId, ValidationError } from "./values.js";

/** The device wallet: what a board asks for, checked and turned into a queued call (docs/02 §3.6). */

export type WalletAction = "send" | "send-nft" | "call";
export const isWalletAction = (raw: unknown): raw is WalletAction => raw === "send" || raw === "send-nft" || raw === "call";

interface WalletCall {
  kind: ActivityKind;
  target: Address;
  value: bigint;
  callData: Hex;
  functionName: string | null;
  args: unknown[] | null;
  subject: string;
  amount: string;
  unit: string;
  /** Token being spent, to report a clear balance error. */
  spends?: { symbol: string; amount: bigint; balance: bigint; decimals: number };
}

export class WalletUnavailableError extends Error {
  readonly statusCode = 503;
  readonly expose = true;
}

const MAX_MESSAGE_BYTES = 1024;
const nftAbi = parseAbi([
  "function safeTransferFrom(address from, address to, uint256 tokenId)",
  "function safeTransferFrom(address from, address to, uint256 id, uint256 value, bytes data)",
]);

const nativeSymbol = (chain: SupportedChainKey) => CHAIN_CONFIGS[chain].viemChain.nativeCurrency.symbol;

const TURN_SECONDS = 30;
const TURN_WAIT_MS = 15_000;

/**
 * Runs the checks and the insertion of one device one at a time, so two requests cannot both fit in the
 * same limit. The turn is kept in the database: it also holds between gateways, and it ends by itself if
 * the gateway that has it stops. `renew` must be called right before writing.
 */
async function exclusive<T>(db: DbClient, deviceRef: string, run: (renew: () => Promise<void>) => Promise<T>): Promise<T> {
  const token = crypto.randomUUID();
  const claim = async (mine: string) =>
    (
      await db.query(
        `UPDATE devices SET turn_token = $2, turn_until = now() + make_interval(secs => $3) WHERE id = $1 AND ${mine} RETURNING id`,
        [deviceRef, token, TURN_SECONDS]
      )
    ).rows.length > 0;
  const giveUp = Date.now() + TURN_WAIT_MS;
  while (!(await claim("(turn_until IS NULL OR turn_until < now())"))) {
    if (Date.now() > giveUp) throw new WalletUnavailableError("This wallet is busy with another action. Nothing was sent; try again.");
    await new Promise((r) => setTimeout(r, 40 + Math.random() * 80));
  }
  try {
    return await run(async () => {
      if (!(await claim("turn_token = $2"))) throw new WalletUnavailableError("This took too long. Nothing was sent; try again.");
    });
  } finally {
    await db.query("UPDATE devices SET turn_until = NULL WHERE id = $1 AND turn_token = $2", [deviceRef, token]).catch(() => {});
  }
}

function parseAmount(raw: unknown, decimals: number, field: string): bigint {
  const text = typeof raw === "number" ? String(raw) : raw;
  if (typeof text !== "string" || !/^\d{1,60}(\.\d+)?$/.test(text)) {
    throw new ValidationError(`${field} must be an amount in text, such as "0.01".`);
  }
  const [whole = "0", fraction = ""] = text.split(".");
  const digits = fraction.replace(/0+$/, "");
  if (digits.length > decimals) throw new ValidationError(`${field} has more than ${decimals} decimals.`);
  return BigInt(whole + digits.padEnd(decimals, "0"));
}

/** null means the native coin. */
function resolveToken(chain: SupportedChainKey, raw: unknown): Address | null {
  if (raw === undefined || raw === null || raw === "") return null;
  if (typeof raw === "string" && !raw.startsWith("0x")) {
    const symbol = raw.trim().toUpperCase();
    if (symbol === nativeSymbol(chain).toUpperCase()) return null;
    const known = CHAIN_CONFIGS[chain].tokens;
    if (known[symbol]) return known[symbol]!;
    const names = [nativeSymbol(chain), ...Object.keys(known)].join(", ");
    throw new ValidationError(`Unknown token '${raw}'. Use its contract address or one of: ${names}.`);
  }
  return parseAddress(raw, "token");
}

function assertManagedKey(device: HardwareDevice): void {
  if (device.signing_mode === "EDGE_ECDSA" || !device.encrypted_private_key) {
    throw new ValidationError("This device keeps its own key, so the gateway cannot use its wallet.");
  }
}

function assertLive(chain: ChainAdapter, key: SupportedChainKey): void {
  if (!chain.isLive(key)) {
    throw new WalletUnavailableError(`This gateway is not connected to ${CHAIN_CONFIGS[key].name} yet, so nothing can be sent.`);
  }
}

// ---------------------------------------------------------------------------
// Reads
// ---------------------------------------------------------------------------

async function spentToday(db: DbClient, device: HardwareDevice): Promise<bigint> {
  const { rows } = await db.query<{ wei: string }>(
    `SELECT COALESCE(sum(call_value), 0)::text AS wei FROM events
     WHERE device_ref = $1 AND NOT by_owner AND status <> 'FAILED' AND created_at >= now() - interval '24 hours'`,
    [device.id]
  );
  return BigInt(rows[0]?.wei ?? "0");
}

export async function walletView(db: DbClient, chain: ChainAdapter, device: HardwareDevice) {
  const key = parseChainKey(device.chain);
  const [wei, spent] = await Promise.all([chain.getBalance(key, device.device_wallet as Address), spentToday(db, device)]);
  return {
    address: device.device_wallet,
    chain: key,
    chain_id: CHAIN_CONFIGS[key].chainId,
    symbol: nativeSymbol(key),
    balance: formatEther(wei),
    balance_wei: wei.toString(),
    access: device.wallet_access,
    daily_spend_limit: device.daily_spend_limit_wei === null ? null : formatEther(BigInt(device.daily_spend_limit_wei)),
    spent_today: formatEther(spent),
  };
}

export async function tokenBalance(chain: ChainAdapter, device: HardwareDevice, rawToken: unknown) {
  const key = parseChainKey(device.chain);
  const token = resolveToken(key, rawToken);
  if (!token) {
    const wei = await chain.getBalance(key, device.device_wallet as Address);
    return { token: null, symbol: nativeSymbol(key), decimals: 18, balance: formatEther(wei), balance_raw: wei.toString() };
  }
  const info = await chain.getToken(key, token, device.device_wallet as Address);
  if (!info) throw new ValidationError(`There is no token at ${token} on ${CHAIN_CONFIGS[key].name}.`);
  return tokenView(token, info);
}

/** So many times the price at once is the owner loading the wallet, not that many customers: it counts once. */
const LOAD_TIMES = 10n;

/**
 * Whether `amount` has come in since the board last looked. The board remembers `since` (what its wallet
 * held then) and sends it back, so nothing is stored here and a payment between two questions still counts.
 */
export async function incomingPayment(chain: ChainAdapter, device: HardwareDevice, body: Record<string, unknown>) {
  assertLive(chain, parseChainKey(device.chain));
  const held = await tokenBalance(chain, device, body.token);
  const amount = parseAmount(body.amount, held.decimals, "amount");
  if (amount === 0n) throw new ValidationError("amount must be greater than zero.");
  const balance = BigInt(held.balance_raw);
  let since = balance;
  if (body.since !== undefined && body.since !== null && body.since !== "") {
    if (typeof body.since !== "string" || !/^\d{1,78}$/.test(body.since)) {
      throw new ValidationError("since must be the text this endpoint answered before.");
    }
    since = BigInt(body.since);
    // The wallet spent something meanwhile: count from what is left.
    if (since > balance) since = balance;
  }
  const paid = balance - since >= amount;
  const loaded = balance - since >= amount * LOAD_TIMES;
  return {
    paid,
    symbol: held.symbol,
    amount: formatUnits(amount, held.decimals),
    received: formatUnits(balance - since, held.decimals),
    // What came in above the price stays pending for the next question, unless it was a load.
    since: (loaded ? balance : paid ? since + amount : since).toString(),
  };
}

function tokenView(token: Address, info: TokenInfo) {
  return {
    token,
    symbol: info.symbol,
    decimals: info.decimals,
    balance: formatUnits(info.balance, info.decimals),
    balance_raw: info.balance.toString(),
  };
}

/** Less ETH than this, 0.000001, does not pay for its own way out. Taking everything out leaves some of it. */
const DUST_WEI = 10n ** 12n;

/** What would be lost with the wallet, in words; null when it is empty. */
export async function remainingFunds(chain: ChainAdapter, device: HardwareDevice): Promise<string | null> {
  const key = parseChainKey(device.chain);
  if (!chain.isLive(key) || !device.encrypted_private_key) return null;
  const [native, tokens] = await Promise.all([tokenBalance(chain, device, null), knownTokenBalances(chain, device)]);
  const held = [native, ...tokens].filter((t) => BigInt(t.balance_raw) > (t === native ? DUST_WEI : 0n));
  return held.length ? held.map((t) => `${t.balance} ${t.symbol}`).join(" and ") : null;
}

/** Balances of the tokens the gateway knows by symbol. One that is not deployed on the network is left out. */
export async function knownTokenBalances(chain: ChainAdapter, device: HardwareDevice) {
  const key = parseChainKey(device.chain);
  const tokens: Address[] = Object.values(CHAIN_CONFIGS[key].tokens);
  const infos = await Promise.all(tokens.map((token) => chain.getToken(key, token, device.device_wallet as Address)));
  return infos.flatMap((info, i) => (info ? [tokenView(tokens[i]!, info)] : []));
}

export async function readContract(chain: ChainAdapter, device: HardwareDevice, body: Record<string, unknown>) {
  const key = parseChainKey(device.chain);
  const contract = parseAddress(body.contract, "contract");
  const fn = parseFunctionSignature(body.function, "read");
  const abi: Abi = [fn];
  const data = encodeFunctionData({ abi, functionName: fn.name, args: coerceArgs(fn, body.args) });
  const res = await chain.tryCall(key, { from: device.device_wallet as Address, to: contract, data, value: 0n });
  if (!res.ok) throw new ValidationError(`The contract did not answer: ${res.reason}.`);
  if (res.data === "0x") throw new ValidationError(`There is no contract with ${fn.name}() at ${contract} on ${CHAIN_CONFIGS[key].name}.`);
  try {
    return { contract, function: fn.name, result: toJsonSafe(decodeFunctionResult({ abi, functionName: fn.name, data: res.data })) };
  } catch {
    throw new ValidationError(`${fn.name} does not return what you wrote after "returns".`);
  }
}

export async function signText(chain: ChainAdapter, device: HardwareDevice, body: Record<string, unknown>) {
  assertManagedKey(device);
  if (device.wallet_access !== "OPEN") throw new ValidationError("This wallet is restricted to approved contracts and cannot sign messages.");
  if (typeof body.message !== "string" || !body.message || Buffer.byteLength(body.message, "utf8") > MAX_MESSAGE_BYTES) {
    throw new ValidationError(`message must be text of 1 to ${MAX_MESSAGE_BYTES} bytes.`);
  }
  const signature = await chain.signMessage(device.encrypted_private_key!, body.message);
  return { address: device.device_wallet, message: body.message, signature };
}

export async function actionStatus(db: DbClient, device: HardwareDevice, eventId: string) {
  const { rows } = await db.query<{ event_id: string; status: string; tx_hash: string | null; explorer_url: string | null; error: string | null }>(
    "SELECT event_id, status, tx_hash, explorer_url, error_message AS error FROM events WHERE route = $1 AND event_id = $2",
    [device.route, eventId]
  );
  return rows[0] ?? null;
}

/** Longest value a board on a cable can take: its whole line has 512 bytes at most (docs/02 §7). */
const MAX_ANSWER_CHARS = 400;

/**
 * Answers a question of a board that talks through a cable (docs/02 §4, ASK). Every value is text, so the
 * smallest boards can use it without parsing anything.
 */
export async function answerQuestion(db: DbClient, chain: ChainAdapter, device: HardwareDevice, frame: Record<string, unknown>): Promise<{ value: string; paid?: boolean }> {
  switch (frame.ask) {
    case "address":
      return { value: device.device_wallet };
    case "balance":
      return { value: (await tokenBalance(chain, device, frame.token)).balance };
    case "incoming": {
      const { since, paid } = await incomingPayment(chain, device, frame);
      return { value: since, paid };
    }
    case "read": {
      const { result } = await readContract(chain, device, frame);
      const value = typeof result === "string" ? result : JSON.stringify(result);
      if (JSON.stringify(value).length > MAX_ANSWER_CHARS) throw new ValidationError("The answer is too long for this board. Read something smaller.");
      return { value };
    }
    case "sign":
      return { value: (await signText(chain, device, frame)).signature };
    case "action": {
      const status = await actionStatus(db, device, String(frame.event_id ?? ""));
      if (status?.status === "FAILED") throw new ValidationError(status.error ?? "The action failed.");
      return { value: status?.status ?? "UNKNOWN" };
    }
    default:
      throw new ValidationError("ask must be address, balance, incoming, read, sign or action.");
  }
}

// ---------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------

async function buildSend(chain: ChainAdapter, key: SupportedChainKey, device: HardwareDevice, body: Record<string, unknown>): Promise<WalletCall> {
  const to = parseAddress(body.to, "to");
  const token = resolveToken(key, body.token);
  if (isAddressEqual(to, device.device_wallet as Address)) throw new ValidationError("to is this wallet's own address.");
  if (!token) {
    const value = parseAmount(body.amount, 18, "amount");
    if (value === 0n) throw new ValidationError("amount must be greater than zero.");
    return { kind: "PAYMENT", target: to, value, callData: "0x", functionName: null, args: null, subject: to, amount: formatEther(value), unit: nativeSymbol(key) };
  }
  const info = await chain.getToken(key, token, device.device_wallet as Address);
  if (!info) throw new ValidationError(`There is no token at ${token} on ${CHAIN_CONFIGS[key].name}.`);
  const amount = parseAmount(body.amount, info.decimals, "amount");
  if (amount === 0n) throw new ValidationError("amount must be greater than zero.");
  return {
    kind: "PAYMENT",
    target: token,
    value: 0n,
    callData: encodeFunctionData({ abi: erc20Abi, functionName: "transfer", args: [to, amount] }),
    functionName: "transfer",
    args: [to, amount],
    subject: to,
    amount: formatUnits(amount, info.decimals),
    unit: info.symbol,
    spends: { symbol: info.symbol, amount, balance: info.balance, decimals: info.decimals },
  };
}

async function buildSendNft(chain: ChainAdapter, key: SupportedChainKey, device: HardwareDevice, body: Record<string, unknown>): Promise<WalletCall> {
  const contract = parseAddress(body.contract, "contract");
  const to = parseAddress(body.to, "to");
  const tokenId = parseAmount(body.token_id, 0, "token_id");
  const quantity = body.quantity === undefined ? 1n : parseAmount(body.quantity, 0, "quantity");
  if (quantity === 0n) throw new ValidationError("quantity must be greater than zero.");
  const standard = await chain.getNftStandard(key, contract);
  if (!standard) throw new ValidationError(`There is no NFT collection at ${contract} on ${CHAIN_CONFIGS[key].name}.`);
  if (standard === "ERC721" && quantity !== 1n) throw new ValidationError("This collection has unique items: quantity must be 1.");
  const from = device.device_wallet as Address;
  const args = standard === "ERC721" ? ([from, to, tokenId] as const) : ([from, to, tokenId, quantity, "0x"] as const);
  return {
    kind: "NFT_TRANSFER",
    target: contract,
    value: 0n,
    callData: encodeFunctionData({ abi: nftAbi, functionName: "safeTransferFrom", args }),
    functionName: "safeTransferFrom",
    args: [...args],
    subject: to,
    amount: quantity.toString(),
    unit: "NFT",
  };
}

async function buildCall(chain: ChainAdapter, key: SupportedChainKey, body: Record<string, unknown>): Promise<WalletCall> {
  const contract = parseAddress(body.contract, "contract");
  const fn = parseFunctionSignature(body.function, "write");
  const args = coerceArgs(fn, body.args);
  const value = body.value === undefined || body.value === null || body.value === "" ? 0n : parseAmount(body.value, 18, "value");
  let callData: Hex;
  try {
    callData = encodeFunctionData({ abi: [fn] as Abi, functionName: fn.name, args });
  } catch (err) {
    throw new ValidationError(`Could not prepare ${fn.name}: ${(err as Error).message.split("\n")[0]}`);
  }
  if (!(await chain.isContract(key, contract))) {
    throw new ValidationError(`There is no contract at ${contract} on ${CHAIN_CONFIGS[key].name}.`);
  }
  return { kind: "CONTRACT_CALL", target: contract, value, callData, functionName: fn.name, args, subject: fn.name.slice(0, 64), amount: formatEther(value), unit: nativeSymbol(key) };
}

/** Null when the ABI pasted by the owner is malformed there: that function is simply not approved. */
function selectorOf(fn: AbiFunction): string | null {
  try {
    return toFunctionSelector(fn).toLowerCase();
  } catch {
    return null;
  }
}

/** Restricted wallets only reach the contracts, and functions, the owner linked to the server. */
export async function isLinked(db: DbClient, serverId: string, call: Pick<WalletCall, "target" | "functionName" | "callData">): Promise<boolean> {
  const { rows } = await db.query<{ abi_json: Abi; allowed_functions: string[] }>(
    "SELECT abi_json, allowed_functions FROM server_contracts WHERE server_id = $1 AND lower(contract_address) = lower($2) AND is_active",
    [serverId, call.target]
  );
  const linked = rows[0];
  if (!linked) return false;
  const names = linked.allowed_functions;
  // The board says which function it wants, so its name proves nothing: another one can share it. What is
  // compared is the selector, against the ABI that the owner gave. A plain payment has no function.
  if (call.functionName === null) return names.length === 0;
  const selector = call.callData.slice(0, 10).toLowerCase();
  return linked.abi_json.some((f) => isWriteFunction(f) && (names.length === 0 || names.includes(f.name)) && selectorOf(f) === selector);
}

async function assertAffordable(db: DbClient, chain: ChainAdapter, key: SupportedChainKey, device: HardwareDevice, call: WalletCall, byOwner: boolean) {
  const symbol = nativeSymbol(key);
  if (call.value > 0n) {
    if (!byOwner && device.daily_spend_limit_wei !== null) {
      const limit = BigInt(device.daily_spend_limit_wei);
      const left = limit - (await spentToday(db, device));
      if (call.value > left) {
        throw new LimitExceededError(
          `Daily spending limit: ${formatEther(limit)} ${symbol} per 24 h, ${formatEther(left > 0n ? left : 0n)} left. The owner can change it in Settings.`
        );
      }
    }
    const balance = await chain.getBalance(key, device.device_wallet as Address);
    if (balance < call.value) {
      throw new ValidationError(
        `Not enough ${symbol}: the wallet has ${formatEther(balance)} and this needs ${formatEther(call.value)}. Load it at ${device.device_wallet}.`
      );
    }
  }

  // A queued action may be what makes this one possible (approve, then buy), so only check the rest when idle.
  const { rows } = await db.query("SELECT 1 FROM events WHERE device_ref = $1 AND status IN ('QUEUED', 'SUBMITTED') LIMIT 1", [device.id]);
  if (rows[0]) return;
  if (call.spends && call.spends.balance < call.spends.amount) {
    const { symbol: token, balance, amount, decimals } = call.spends;
    throw new ValidationError(
      `Not enough ${token}: the wallet has ${formatUnits(balance, decimals)} and this needs ${formatUnits(amount, decimals)}. Load it at ${device.device_wallet}.`
    );
  }
  const attempt = await chain.tryCall(key, { from: device.device_wallet as Address, to: call.target, data: call.callData, value: call.value });
  if (!attempt.ok) throw new ValidationError(`The action would fail: ${attempt.reason}.`);
}

/** Checks and queues something the device wants to do with its wallet. */
export async function performWalletAction(params: {
  db: DbClient;
  chain: ChainAdapter;
  device: HardwareDevice;
  action: WalletAction;
  body: Record<string, unknown>;
  /** The owner acting from the dashboard: not bound by the limits set for the device. */
  byOwner?: boolean;
  onQueued?: () => void;
}): Promise<IngestResult> {
  const { db, chain, device, action, body, byOwner = false } = params;
  const key = parseChainKey(device.chain);
  const eventId = parseEventId(body.event_id, generateEventId);
  const data = parseData(body.data, body.data_json);
  assertManagedKey(device);

  const cached = await findExisting(db, device.route, eventId, device);
  if (cached) return cached;
  assertLive(chain, key);
  if (!byOwner) await touchDevice(db, device.id);

  const call =
    action === "send" ? await buildSend(chain, key, device, body)
    : action === "send-nft" ? await buildSendNft(chain, key, device, body)
    : await buildCall(chain, key, body);

  const registry = CHAIN_CONFIGS[key].registryAddress;
  if (isAddressEqual(call.target, device.device_wallet as Address) || (registry && isAddressEqual(call.target, registry))) {
    throw new ValidationError("A device cannot act on that address.");
  }
  if (!byOwner && device.wallet_access !== "OPEN" && !(await isLinked(db, device.server_id, call))) {
    throw new ValidationError("This wallet only works with its approved contracts. The owner can change that in Settings.");
  }

  const result = await exclusive(db, device.id, async (renew) => {
    if (!byOwner) await assertDailyTxLimit(db, device);
    await assertAffordable(db, chain, key, device, call, byOwner);
    await renew();
    return enqueue(db, device, {
      eventId,
      action: "CALL_CONTRACT",
      kind: call.kind,
      subject: call.subject,
      // Shown in the dashboard only; the exact amount travels in the calldata.
      value: encodeValue(call.amount.replace(/(\.\d{18})\d+$/, "$1")),
      unit: call.unit,
      data,
      nonce: 0n, // the worker takes the live account nonce
      call,
      byOwner,
    });
  });
  if (!result.cached) params.onQueued?.();
  return result;
}
