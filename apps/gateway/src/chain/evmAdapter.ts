import {
  BaseError,
  ContractFunctionExecutionError,
  ContractFunctionRevertedError,
  createPublicClient,
  decodeErrorResult,
  encodeFunctionData,
  erc20Abi,
  formatEther,
  hashTypedData,
  http,
  HttpRequestError,
  isAddressEqual,
  keccak256,
  NonceTooLowError,
  TransactionNotFoundError,
  TransactionReceiptNotFoundError,
  fallback,
  parseAbi,
  recoverAddress,
  serializeSignature,
  TimeoutError,
  toHex,
  type Abi,
  type Address,
  type Hex,
  type PublicClient,
  type SignedAuthorization,
} from "viem";
import { generatePrivateKey, privateKeyToAccount, type PrivateKeyAccount } from "viem/accounts";
import { CHAIN_CONFIGS, config, type SupportedChainKey } from "../config/env.js";
import { readRepoFile } from "../config/files.js";
import { decryptText, encryptText } from "../infra/crypto.js";
import { ACCOUNT_TYPES, REGISTRY_TYPES, accountDomain, registryDomain, routeHash, utf8Hash } from "./typedData.js";
import { ChainUnavailableError } from "./types.js";
import type {
  ChainAdapter,
  ChainJob,
  ChainStatusInfo,
  DeviceChainState,
  OnchainDevice,
  ReceiptOutcome,
  SignedTx,
  TokenInfo,
} from "./types.js";

const SECP256K1_N = 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n;
const SIGNATURE_TTL_SECONDS = 3600n;
/** Where ElectrorexDeviceAccount keeps its nonce (ERC-7201, "electrorex.device-account"). */
const ACCOUNT_NONCE_SLOT = "0x8bb490f3ee6f69488dbe54925b747360dcefe3ddace9938aca2d53820720ce00";
const RECEIPT_TIMEOUT_MS = 90_000;
const NONCE_MEMORY_MS = 10_000;
const NODES_AGREE_MS = 10_000;
const withMargin = (gas: bigint) => (gas * 12n) / 10n;

/** The nodes of a network. They answer in some 30 ms: if one takes long or refuses, the next one is asked at once. */
const transportOf = (chain: SupportedChainKey) => {
  const urls = CHAIN_CONFIGS[chain].rpcUrls;
  const [retryCount, timeout] = urls.length > 1 ? [0, 2_500] : [1, 8_000];
  return fallback(urls.map((url) => http(url, { retryCount, timeout })), { retryCount: 1 });
};

/** A failure that retrying cannot fix (bad signature, used nonce, paused device…). */
export class PermanentChainError extends Error {}

/** Registry custom errors that will never succeed on retry. */
const PERMANENT_ERRORS = new Set([
  "AlreadyRegistered",
  "DeviceNotRegistered",
  "DevicePaused",
  "NotOwner",
  "ZeroAddress",
  "EmptyRoute",
  "SignatureExpired",
  "InvalidSignature",
  "InvalidNonce",
  "InvalidRecord",
  "InvalidTarget",
  // ElectrorexDeviceAccount
  "NotAllowed",
  "CallFailed",
]);

function loadAbi(contract: string): Abi {
  const file = readRepoFile(`contracts/abi/${contract}.json`);
  if (!file) throw new Error(`The ABI of ${contract} is missing. Run 'pnpm build:contracts'.`);
  return (JSON.parse(file) as { abi: Abi }).abi;
}

/** Errors most tokens and NFTs share (OpenZeppelin v5). Error(string) and Panic are decoded by viem. */
const COMMON_ERRORS = parseAbi([
  "error ERC20InsufficientBalance(address sender, uint256 balance, uint256 needed)",
  "error ERC20InsufficientAllowance(address spender, uint256 allowance, uint256 needed)",
  "error ERC721NonexistentToken(uint256 tokenId)",
  "error ERC721IncorrectOwner(address sender, uint256 tokenId, address owner)",
  "error ERC721InsufficientApproval(address operator, uint256 tokenId)",
  "error ERC1155InsufficientBalance(address sender, uint256 balance, uint256 needed, uint256 tokenId)",
]);

const COMMON_REASONS: Record<string, string> = {
  ERC20InsufficientBalance: "not enough tokens in the wallet",
  ERC20InsufficientAllowance: "that contract may not spend this token yet; call approve(address,uint256) on the token first",
  ERC721NonexistentToken: "that NFT does not exist",
  ERC721IncorrectOwner: "that NFT belongs to another wallet",
  ERC721InsufficientApproval: "that contract may not move this NFT yet; approve it first",
  ERC1155InsufficientBalance: "not enough units of that item in the wallet",
};

/** Turns the revert data of a third-party contract into a sentence. */
export function explainRevert(data: Hex | null): string {
  if (!data || data === "0x") return "the contract rejected it without giving a reason";
  try {
    const { errorName, args } = decodeErrorResult({ abi: COMMON_ERRORS as Abi, data });
    if (errorName === "Error") return String(args?.[0]);
    return COMMON_REASONS[errorName] ?? errorName;
  } catch {
    return `the contract rejected it with its own error ${data.slice(0, 10)}`;
  }
}

function isNetworkFailure(err: unknown): boolean {
  return err instanceof BaseError && err.walk((e) => e instanceof HttpRequestError || e instanceof TimeoutError) !== null;
}

/** Finds raw revert data anywhere in a viem error chain. */
function revertData(err: BaseError): Hex | null {
  let found: Hex | null = null;
  err.walk((e) => {
    const data = (e as { data?: unknown }).data;
    if (typeof data === "string" && data.startsWith("0x") && data.length >= 10) found = data as Hex;
    return false;
  });
  return found;
}

/** Converts viem errors from simulation/sending into retryable vs permanent errors with clear messages. */
function classifyError(err: unknown, what: string, abis: Abi[]): Error {
  if (err instanceof BaseError) {
    let name: string | null = null;
    let args: readonly unknown[] | undefined;
    const reverted = err.walk((e) => e instanceof ContractFunctionRevertedError);
    if (reverted instanceof ContractFunctionRevertedError) {
      name = reverted.data?.errorName ?? reverted.reason ?? null;
      args = reverted.data?.args;
    } else {
      const data = revertData(err);
      for (const abi of data ? abis : []) {
        try {
          ({ errorName: name, args } = decodeErrorResult({ abi, data: data! }));
          break;
        } catch {
          // not an error of this ABI
        }
      }
    }
    if (name === "CallFailed" && args) {
      return new PermanentChainError(`The action was rejected: ${explainRevert(args[1] as Hex)}.`);
    }
    if (name) {
      const msg = `${what} rejected on-chain: ${name}`;
      return PERMANENT_ERRORS.has(name) ? new PermanentChainError(msg) : new Error(msg);
    }
    return new Error(`${what} failed: ${err.shortMessage}`);
  }
  return err instanceof Error ? err : new Error(String(err));
}

/**
 * ChainAdapter for the networks of config/networks.ts, backed by viem, ElectrorexRegistry and
 * ElectrorexDeviceAccount.
 */
export class EvmAdapter implements ChainAdapter {
  private readonly abi: Abi = loadAbi("ElectrorexRegistry");
  private readonly accountAbi: Abi = loadAbi("ElectrorexDeviceAccount");
  private readonly relayer: PrivateKeyAccount | null;
  private readonly owner: PrivateKeyAccount | null;
  private readonly publicClients = new Map<SupportedChainKey, PublicClient>();
  /** Serializes relayer transactions so their account nonces never collide. */
  private sendQueue: Promise<unknown> = Promise.resolve();

  /** The last relayer transaction that each network took. */
  private readonly lastSent = new Map<SupportedChainKey, { nonce: number; at: number }>();
  private readonly anyTarget = new Map<SupportedChainKey, Address>();
  private readonly preparedAt = new Map<Hex, number>();

  /** `confirmWaitMs`: how long to wait for a step that another one depends on. */
  constructor(private readonly confirmWaitMs = RECEIPT_TIMEOUT_MS) {
    this.relayer = config.relayerPrivateKey ? privateKeyToAccount(config.relayerPrivateKey) : null;
    this.owner = config.ownerPrivateKey ? privateKeyToAccount(config.ownerPrivateKey) : null;
  }

  status(chain: SupportedChainKey): ChainStatusInfo {
    const net = CHAIN_CONFIGS[chain];
    return {
      chain,
      name: net.name,
      chainId: net.chainId,
      isTestnet: net.isTestnet,
      explorerBaseUrl: net.explorerBaseUrl,
      registryAddress: net.registryAddress,
      registryExplorerUrl: net.registryAddress ? this.explorerAddressUrl(chain, net.registryAddress) : null,
      accountImplAddress: net.accountImplAddress,
      liveEnabled: this.isLive(chain),
      relayerAddress: this.relayer?.address ?? null,
      ownerAddress: this.owner?.address ?? null,
    };
  }

  isLive(chain: SupportedChainKey): boolean {
    const net = CHAIN_CONFIGS[chain];
    return Boolean(net.registryAddress && net.accountImplAddress && this.relayer && this.owner);
  }

  ownerAddress(): Address | null {
    return this.owner?.address ?? null;
  }

  generateCustodialWallet() {
    const pk = generatePrivateKey();
    return { address: privateKeyToAccount(pk).address, encryptedPrivateKey: encryptText(pk, config.masterKey) };
  }

  explorerTxUrl(chain: SupportedChainKey, txHash: string): string {
    return `${CHAIN_CONFIGS[chain].explorerBaseUrl}/tx/${txHash}`;
  }

  explorerAddressUrl(chain: SupportedChainKey, address: string): string {
    return `${CHAIN_CONFIGS[chain].explorerBaseUrl}/address/${address}`;
  }

  // ---------------------------------------------------------------------------
  // Signing
  // ---------------------------------------------------------------------------

  private domain(chain: SupportedChainKey) {
    const net = CHAIN_CONFIGS[chain];
    // Off-chain mode without a registry still produces well-formed signatures bound to the zero address.
    return registryDomain(net.chainId, net.registryAddress ?? "0x0000000000000000000000000000000000000000");
  }

  private deviceDigest(job: ChainJob): Hex {
    if (job.action === "CALL_CONTRACT") {
      return hashTypedData({
        domain: accountDomain(CHAIN_CONFIGS[job.chain].chainId, job.deviceWallet),
        types: ACCOUNT_TYPES,
        primaryType: "Execute",
        message: this.executeMessage(job, job.nonce),
      });
    }
    return hashTypedData({
      domain: this.domain(job.chain),
      types: REGISTRY_TYPES,
      primaryType: "RecordEvent",
      message: this.recordMessage(job),
    });
  }

  private recordMessage(job: ChainJob) {
    return {
      deviceId: job.deviceId,
      kind: job.kind,
      subjectHash: utf8Hash(job.subject),
      value: job.value,
      decimals: job.decimals,
      unit: job.unit,
      payloadHash: job.payloadHash,
      nonce: job.nonce,
      deadline: job.deadline,
    };
  }

  private executeMessage(job: ChainJob, nonce: bigint) {
    if (!job.target || !job.callData) throw new PermanentChainError("CALL_CONTRACT job without target/callData");
    return {
      deviceId: job.deviceId,
      calls: [{ target: job.target, value: job.callValue, data: job.callData }],
      payloadHash: job.payloadHash,
      nonce,
      deadline: job.deadline,
    };
  }

  async normalizeEdgeSignature(job: ChainJob, signature: Hex): Promise<Hex | null> {
    const hex = signature.slice(2);
    if (!/^[0-9a-fA-F]+$/.test(hex) || (hex.length !== 128 && hex.length !== 130)) return null;
    const r = `0x${hex.slice(0, 64)}` as Hex;
    let s = BigInt(`0x${hex.slice(64, 128)}`);
    if (s === 0n || s >= SECP256K1_N) return null;
    if (s > SECP256K1_N / 2n) s = SECP256K1_N - s; // canonical low-s form
    const digest = this.deviceDigest(job);
    for (const yParity of [0, 1] as const) {
      const candidate = serializeSignature({ r, s: toHex(s, { size: 32 }), yParity });
      try {
        if (isAddressEqual(await recoverAddress({ hash: digest, signature: candidate }), job.deviceWallet)) {
          return candidate;
        }
      } catch {
        // invalid point for this parity
      }
    }
    return null;
  }

  private custodialAccount(job: ChainJob): PrivateKeyAccount {
    if (!job.encryptedPrivateKey) throw new PermanentChainError("Device has no custodial key");
    return privateKeyToAccount(decryptText(job.encryptedPrivateKey, config.masterKey) as Hex);
  }

  private async deviceSignature(job: ChainJob, nonce = job.nonce): Promise<Hex> {
    if (job.signingMode === "EDGE_ECDSA") {
      if (!job.edgeSignature) throw new PermanentChainError("Edge device event without signature");
      return job.edgeSignature;
    }
    const account = this.custodialAccount(job);
    if (job.action === "CALL_CONTRACT") {
      return account.signTypedData({
        domain: accountDomain(CHAIN_CONFIGS[job.chain].chainId, job.deviceWallet),
        types: ACCOUNT_TYPES,
        primaryType: "Execute",
        message: this.executeMessage(job, nonce),
      });
    }
    return account.signTypedData({
      domain: this.domain(job.chain),
      types: REGISTRY_TYPES,
      primaryType: "RecordEvent",
      message: this.recordMessage(job),
    });
  }

  signOffchain(job: ChainJob): Promise<Hex> {
    return this.deviceSignature(job);
  }

  // ---------------------------------------------------------------------------
  // Reads
  // ---------------------------------------------------------------------------

  private client(chain: SupportedChainKey): PublicClient {
    let client = this.publicClients.get(chain);
    if (!client) {
      client = createPublicClient({ chain: CHAIN_CONFIGS[chain].viemChain, transport: transportOf(chain) });
      this.publicClients.set(chain, client);
    }
    return client;
  }

  private registry(chain: SupportedChainKey): Address {
    const address = CHAIN_CONFIGS[chain].registryAddress;
    if (!address) throw new PermanentChainError(`No ElectrorexRegistry configured for ${chain}`);
    return address;
  }

  async getOnchainDevice(chain: SupportedChainKey, deviceId: Hex): Promise<OnchainDevice | null> {
    if (!CHAIN_CONFIGS[chain].registryAddress) return null;
    const dev = (await this.client(chain).readContract({
      address: this.registry(chain),
      abi: this.abi,
      functionName: "getDevice",
      args: [deviceId],
    })) as { owner: Address; signer: Address; nonce: bigint; policyNonce: bigint; active: boolean };
    return {
      registered: !isAddressEqual(dev.owner, "0x0000000000000000000000000000000000000000"),
      owner: dev.owner,
      signer: dev.signer,
      nonce: dev.nonce,
      policyNonce: dev.policyNonce,
      active: dev.active,
    };
  }

  async waitForReceipt(chain: SupportedChainKey, txHash: Hex, timeoutMs: number): Promise<ReceiptOutcome> {
    const client = this.client(chain);
    const until = Date.now() + timeoutMs;
    // It is confirmed in about half a second: ask often at first, and less and less afterwards.
    for (let asked = 1, pause = 200; ; asked++, pause = asked < 8 ? 200 : Math.min(pause * 1.6, 3_000)) {
      try {
        const receipt = await client.getTransactionReceipt({ hash: txHash });
        return receipt.status === "success"
          ? { state: "success", blockNumber: receipt.blockNumber }
          : { state: "reverted", reason: "transaction reverted on-chain" };
      } catch (err) {
        if (!(err instanceof TransactionReceiptNotFoundError)) throw err;
      }
      if (Date.now() + pause > until) break;
      await new Promise((r) => setTimeout(r, pause));
    }
    const tx = await client.getTransaction({ hash: txHash }).catch((err) => {
      if (err instanceof TransactionNotFoundError) return null;
      throw err;
    });
    return tx ? { state: "pending" } : { state: "not_found" };
  }

  async getDeviceState(params: { chain: SupportedChainKey; deviceId: Hex; deviceWallet: string }): Promise<DeviceChainState> {
    const { chain, deviceId } = params;
    const state: DeviceChainState = {
      chain,
      chainId: CHAIN_CONFIGS[chain].chainId,
      ethWei: "0",
      ethFormatted: "0",
      onChainNonce: "0",
      isRegisteredOnChain: false,
      isActiveOnChain: false,
    };
    try {
      const wei = await this.client(chain).getBalance({ address: params.deviceWallet as Address });
      state.ethWei = wei.toString();
      state.ethFormatted = formatEther(wei);
      const dev = await this.getOnchainDevice(chain, deviceId);
      if (dev?.registered) {
        state.onChainNonce = dev.nonce.toString();
        state.isRegisteredOnChain = true;
        state.isActiveOnChain = dev.active;
      }
    } catch {
      // RPC hiccups must not break dashboard reads; the zeroed state is returned.
    }
    return state;
  }

  // ---------------------------------------------------------------------------
  // Writes (relayer pays gas)
  // ---------------------------------------------------------------------------

  private requireKeys(): { relayer: PrivateKeyAccount; owner: PrivateKeyAccount } {
    if (!this.relayer || !this.owner) throw new PermanentChainError("Relayer/owner keys are not configured");
    return { relayer: this.relayer, owner: this.owner };
  }

  /**
   * Signs a relayer transaction, hands it to `record` and broadcasts it; one at a time across the process.
   * Until `record` returns nothing has been sent, so an error means that nothing happened.
   */
  private relay(
    chain: SupportedChainKey,
    what: string,
    prepare: (relayer: PrivateKeyAccount) => Promise<{ to: Address; data: Hex; gas: bigint; authorizationList?: SignedAuthorization[] }>,
    record?: (tx: { txHash: Hex; rawTx: Hex }) => Promise<void>
  ): Promise<Hex> {
    const run = async (): Promise<Hex> => {
      const { relayer } = this.requireKeys();
      const client = this.client(chain);
      let rawTx: Hex;
      let nonce: number;
      try {
        const [{ authorizationList, ...call }, fees, count] = await Promise.all([
          prepare(relayer),
          client.estimateFeesPerGas(),
          client.getTransactionCount({ address: relayer.address, blockTag: "pending" }),
        ]);
        // A public node may take a moment to count the transaction that was just sent.
        const last = this.lastSent.get(chain);
        nonce = last && Date.now() - last.at < NONCE_MEMORY_MS ? Math.max(count, last.nonce + 1) : count;
        const common = { ...call, ...fees, nonce, chainId: CHAIN_CONFIGS[chain].chainId };
        rawTx = await relayer.signTransaction(authorizationList ? { ...common, type: "eip7702", authorizationList } : { ...common, type: "eip1559" });
      } catch (err) {
        throw classifyError(err, what, [this.accountAbi, this.abi]);
      }
      const txHash = keccak256(rawTx);
      await record?.({ txHash, rawTx });
      try {
        await client.sendRawTransaction({ serializedTransaction: rawTx });
        this.lastSent.set(chain, { nonce, at: Date.now() });
      } catch (err) {
        this.lastSent.delete(chain);
        // The answer may be lost although the network took it. Whoever recorded it follows the hash.
        if (!record) throw classifyError(err, what, [this.accountAbi, this.abi]);
      }
      return txHash;
    };
    const next = this.sendQueue.then(run, run);
    this.sendQueue = next.catch(() => undefined);
    return next;
  }

  async rebroadcast(chain: SupportedChainKey, txHash: Hex, rawTx: Hex): Promise<"sent" | "gone"> {
    const client = this.client(chain);
    try {
      await client.sendRawTransaction({ serializedTransaction: rawTx });
    } catch (err) {
      if (!(err instanceof BaseError) || isNetworkFailure(err)) throw err;
      // Its place is taken: by itself, if the network has it, or by another transaction.
      if (err.walk((e) => e instanceof NonceTooLowError || /nonce too low/i.test((e as Error).message))) {
        const known = await client.getTransaction({ hash: txHash }).catch((e: Error) => {
          if (e.name === "TransactionNotFoundError") return null;
          throw e;
        });
        return known ? "sent" : "gone";
      }
      if (!/already known|already imported|known transaction/i.test(err.message)) throw err;
    }
    return "sent";
  }

  /** Sends a registry call from the relayer, if estimating its gas shows that it would work. */
  private send(
    chain: SupportedChainKey,
    functionName: string,
    args: readonly unknown[],
    record?: (tx: { txHash: Hex; rawTx: Hex }) => Promise<void>
  ): Promise<Hex> {
    const address = this.registry(chain);
    return this.relay(chain, functionName, async (relayer) => {
      const gas = await this.client(chain).estimateContractGas({ account: relayer, address, abi: this.abi, functionName, args });
      return { to: address, data: encodeFunctionData({ abi: this.abi, functionName, args }), gas: withMargin(gas) };
    }, record);
  }

  private async sendAndConfirm(chain: SupportedChainKey, functionName: string, args: readonly unknown[]) {
    const hash = await this.send(chain, functionName, args);
    const outcome = await this.waitForReceipt(chain, hash, this.confirmWaitMs);
    if (outcome.state !== "success") throw new Error(`${functionName} not confirmed (${outcome.state}): ${hash}`);
  }

  private ownerDeadline(): bigint {
    return BigInt(Math.floor(Date.now() / 1000)) + SIGNATURE_TTL_SECONDS;
  }

  private async registrationArgs(job: ChainJob) {
    const { owner } = this.requireKeys();
    if (!isAddressEqual(owner.address, job.ownerAddress)) {
      throw new PermanentChainError(
        `Device owner ${job.ownerAddress} is not the platform owner key; the owner must register it on-chain.`
      );
    }
    const reg = { route: job.route, owner: job.ownerAddress, signer: job.deviceWallet, deadline: this.ownerDeadline() };
    const ownerSig = await owner.signTypedData({
      domain: this.domain(job.chain),
      types: REGISTRY_TYPES,
      primaryType: "RegisterDevice",
      message: { routeHash: routeHash(job.route), owner: reg.owner, signer: reg.signer, deadline: reg.deadline },
    });
    return { reg, ownerSig };
  }

  async submit(job: ChainJob, onchain: OnchainDevice | null, record: (tx: SignedTx) => Promise<void>): Promise<"sent" | "prepared"> {
    try {
      const outcome = await this.submitStep(job, onchain, record);
      if (outcome === "prepared") this.preparedAt.set(job.deviceId, Date.now());
      return outcome;
    } catch (err) {
      // Right after a step, a public node may still answer with how things were before it: that is no refusal.
      const recent = Date.now() - (this.preparedAt.get(job.deviceId) ?? 0) < NODES_AGREE_MS;
      throw recent && err instanceof PermanentChainError ? new Error(err.message) : err;
    }
  }

  private async submitStep(job: ChainJob, onchain: OnchainDevice | null, record: (tx: SignedTx) => Promise<void>): Promise<"sent" | "prepared"> {
    const registered = onchain?.registered ?? false;
    if (registered && !isAddressEqual(onchain!.signer, job.deviceWallet)) {
      await this.pointToWallet(job, onchain!);
      return "prepared";
    }

    if (job.action === "RECORD_DATA") {
      const signature = await this.deviceSignature(job);
      const message = this.recordMessage(job);
      const save = (tx: { txHash: Hex; rawTx: Hex }) => record({ ...tx, signature, nonce: job.nonce });
      if (registered) {
        await this.send(job.chain, "recordWithSig", [message, signature], save);
        return "sent";
      }
      const { reg, ownerSig } = await this.registrationArgs(job);
      await this.send(job.chain, "registerAndRecordWithSig", [reg, ownerSig, message, signature], save);
      return "sent";
    }

    // CALL_CONTRACT: the device acts as itself through its EIP-7702 account.
    const target = job.target!;
    if (!registered) {
      const { reg, ownerSig } = await this.registrationArgs(job);
      await this.sendAndConfirm(job.chain, "registerDeviceWithSig", [reg, ownerSig]);
      return "prepared";
    }
    const [account, changed] = await Promise.all([
      this.getAccountState(job.chain, job.deviceWallet),
      this.ensurePolicy(job, target, onchain!.policyNonce),
    ]);
    if (changed) return "prepared";
    // Custodial devices sign at submission time with the live account nonce; edge devices signed theirs. An
    // action signed before keeps its number, which the account takes only once: it cannot be paid twice.
    const nonce = job.signingMode === "EDGE_ECDSA" || job.nonceIsFinal ? job.nonce : account.nonce;
    if (job.signingMode === "EDGE_ECDSA" && nonce !== account.nonce) {
      throw new PermanentChainError(`Edge intent nonce ${nonce} does not match the account nonce ${account.nonce}.`);
    }
    const deviceSig = await this.deviceSignature(job, nonce);
    const authorization = account.delegated ? undefined : await this.authorization(job);

    const data = encodeFunctionData({
      abi: this.accountAbi,
      functionName: "execute",
      args: [job.deviceId, this.executeMessage(job, nonce).calls, job.payloadHash, nonce, job.deadline, deviceSig],
    });
    await this.sendToAccount(job.chain, job.deviceWallet, data, authorization, (tx) => record({ ...tx, signature: deviceSig, nonce }));
    return "sent";
  }

  async getAccountState(chain: SupportedChainKey, deviceWallet: Address): Promise<{ delegated: boolean; nonce: bigint }> {
    const impl = CHAIN_CONFIGS[chain].accountImplAddress;
    if (!impl) return { delegated: false, nonce: 0n };
    const client = this.client(chain);
    const readNonce = () => client.readContract({ address: deviceWallet, abi: this.accountAbi, functionName: "nonce" }) as Promise<bigint>;
    const [code = "0x", known] = await Promise.all([client.getCode({ address: deviceWallet }), readNonce().catch(() => null)]);
    // EIP-7702 delegation designator: 0xef0100 ‖ implementation address.
    const delegated = code.toLowerCase() === `0xef0100${impl.slice(2)}`.toLowerCase();
    if (delegated) return { delegated: true, nonce: known ?? (await readNonce()) };
    // The count lives in the wallet itself and outlasts the code it points to: a wallet that pointed to
    // an earlier account goes on from where it was. One that never acted has nothing there.
    const stored = await client.getStorageAt({ address: deviceWallet, slot: ACCOUNT_NONCE_SLOT });
    return { delegated: false, nonce: BigInt(stored ?? "0x0") };
  }

  private async authorization(job: ChainJob): Promise<SignedAuthorization> {
    const impl = CHAIN_CONFIGS[job.chain].accountImplAddress;
    if (!impl) throw new PermanentChainError(`No ElectrorexDeviceAccount configured for ${job.chain}`);
    if (job.signingMode === "EDGE_ECDSA") {
      if (!job.edgeAuthorization) {
        throw new PermanentChainError("This edge device is not delegated yet: send its EIP-7702 authorization.");
      }
      return job.edgeAuthorization;
    }
    const eoaNonce = await this.client(job.chain).getTransactionCount({ address: job.deviceWallet });
    return this.custodialAccount(job).signAuthorization({
      contractAddress: impl,
      chainId: CHAIN_CONFIGS[job.chain].chainId,
      nonce: eoaNonce,
    });
  }

  /**
   * Brings the owner's on-chain policy in line with the dashboard: an open wallet needs one approval
   * ever, a restricted one needs an approval per linked contract. Makes one change at most and says if it did.
   */
  private async ensurePolicy(job: ChainJob, target: Address, policyNonce: bigint): Promise<boolean> {
    const read = (functionName: string, args: readonly unknown[]) =>
      this.client(job.chain).readContract({ address: this.registry(job.chain), abi: this.abi, functionName, args });
    const anyTarget = this.anyTarget.get(job.chain) ?? ((await read("ANY_TARGET", [])) as Address);
    this.anyTarget.set(job.chain, anyTarget);
    const isOpen = (await read("isAllowedTarget", [job.deviceId, anyTarget])) as boolean;
    if (isOpen !== job.openWallet) {
      await this.setAllowedTarget(job, anyTarget, job.openWallet, policyNonce + 1n);
      return true;
    }
    if (isOpen || (await read("isAllowedTarget", [job.deviceId, target]))) return false;
    await this.setAllowedTarget(job, target, true, policyNonce + 1n);
    return true;
  }

  /**
   * The registry still names the wallet of an earlier board with this route: one that was deleted, or one
   * of another database. The platform owns it on-chain, so it names the wallet of the board that exists now.
   */
  private async pointToWallet(job: ChainJob, onchain: OnchainDevice): Promise<void> {
    const { owner } = this.requireKeys();
    if (job.signingMode === "EDGE_ECDSA" || !isAddressEqual(owner.address, onchain.owner)) {
      throw new PermanentChainError("The device signer was rotated on-chain; update the device wallet.");
    }
    const policyNonce = onchain.policyNonce + 1n;
    const deadline = this.ownerDeadline();
    const sig = await owner.signTypedData({
      domain: this.domain(job.chain),
      types: REGISTRY_TYPES,
      primaryType: "SetPolicy",
      message: { deviceId: job.deviceId, active: onchain.active, signer: job.deviceWallet, policyNonce, deadline },
    });
    await this.sendAndConfirm(job.chain, "setPolicyWithSig", [job.deviceId, onchain.active, job.deviceWallet, policyNonce, deadline, sig]);
  }

  private async setAllowedTarget(job: ChainJob, target: Address, allowed: boolean, policyNonce: bigint): Promise<void> {
    const { owner } = this.requireKeys();
    if (!isAddressEqual(owner.address, job.ownerAddress)) {
      throw new PermanentChainError("The device owner has not allowed this action on-chain.");
    }
    const deadline = this.ownerDeadline();
    const sig = await owner.signTypedData({
      domain: this.domain(job.chain),
      types: REGISTRY_TYPES,
      primaryType: "SetAllowedTarget",
      message: { deviceId: job.deviceId, target, allowed, policyNonce, deadline },
    });
    await this.sendAndConfirm(
      job.chain,
      "setAllowedTargetWithSig",
      [job.deviceId, target, allowed, policyNonce, deadline, sig]
    );
  }

  /** Sends a relayer-paid transaction to a device account (type 4 when it must be delegated first). */
  private sendToAccount(
    chain: SupportedChainKey,
    deviceWallet: Address,
    data: Hex,
    authorization: SignedAuthorization | undefined,
    record: (tx: { txHash: Hex; rawTx: Hex }) => Promise<void>
  ): Promise<Hex> {
    const authorizationList = authorization ? [authorization] : undefined;
    return this.relay(chain, "device account execute", async (relayer) => {
      const gas = await this.client(chain).estimateGas({ account: relayer, to: deviceWallet, data, authorizationList });
      if (gas > config.maxSponsoredGas) {
        throw new PermanentChainError(`This action needs ${gas} gas; the most this gateway pays for is ${config.maxSponsoredGas}.`);
      }
      return { to: deviceWallet, data, authorizationList, gas: withMargin(gas) };
    }, record);
  }

  // ---------------------------------------------------------------------------
  // Wallet
  // ---------------------------------------------------------------------------

  async getBalance(chain: SupportedChainKey, address: Address): Promise<bigint> {
    return this.online(() => this.client(chain).getBalance({ address }));
  }

  async getToken(chain: SupportedChainKey, token: Address, holder: Address): Promise<TokenInfo | null> {
    const base = { address: token, abi: erc20Abi } as const;
    const client = this.client(chain);
    return this.online(async () => {
      try {
        const [balance, decimals, symbol] = await Promise.all([
          client.readContract({ ...base, functionName: "balanceOf", args: [holder] }),
          client.readContract({ ...base, functionName: "decimals" }),
          client.readContract({ ...base, functionName: "symbol" }).catch(() => "TOKEN"),
        ]);
        return { balance, decimals, symbol: symbol.replace(/[^\x21-\x7e]/g, "").slice(0, 16) || "TOKEN" };
      } catch (err) {
        if (err instanceof ContractFunctionExecutionError && !isNetworkFailure(err)) return null;
        throw err;
      }
    });
  }

  async getNftStandard(chain: SupportedChainKey, contract: Address): Promise<"ERC721" | "ERC1155" | null> {
    const abi = parseAbi(["function supportsInterface(bytes4) view returns (bool)"]);
    const supports = async (id: Hex) => {
      try {
        return await this.client(chain).readContract({ address: contract, abi, functionName: "supportsInterface", args: [id] });
      } catch (err) {
        if (isNetworkFailure(err)) throw err;
        return false;
      }
    };
    return this.online(async () => {
      const [erc721, erc1155] = await Promise.all([supports("0x80ac58cd"), supports("0xd9b67a26")]);
      return erc721 ? "ERC721" : erc1155 ? "ERC1155" : null;
    });
  }

  async isContract(chain: SupportedChainKey, address: Address): Promise<boolean> {
    const code = await this.online(() => this.client(chain).getCode({ address }));
    return Boolean(code && code !== "0x");
  }

  async tryCall(
    chain: SupportedChainKey,
    call: { from: Address; to: Address; data: Hex; value: bigint }
  ): Promise<{ ok: true; data: Hex } | { ok: false; reason: string }> {
    return this.online(async () => {
      try {
        const res = await this.client(chain).call({ account: call.from, to: call.to, data: call.data, value: call.value });
        return { ok: true as const, data: res.data ?? "0x" };
      } catch (err) {
        if (!(err instanceof BaseError) || isNetworkFailure(err)) throw err;
        const data = revertData(err);
        return { ok: false as const, reason: data ? explainRevert(data) : err.shortMessage.replace(/\.$/, "") };
      }
    });
  }

  signMessage(encryptedPrivateKey: string, message: string): Promise<Hex> {
    return privateKeyToAccount(decryptText(encryptedPrivateKey, config.masterKey) as Hex).signMessage({ message });
  }

  /** Reports RPC failures as "try again" instead of as an error of the request. */
  private async online<T>(run: () => Promise<T>): Promise<T> {
    try {
      return await run();
    } catch (err) {
      throw isNetworkFailure(err) ? new ChainUnavailableError() : err;
    }
  }

  async withdrawNative(params: {
    chain: SupportedChainKey;
    encryptedPrivateKey: string;
    destination: Address;
    amountWei?: bigint;
  }): Promise<{ txHash: Hex; amountWei: bigint; explorerUrl: string }> {
    const account = privateKeyToAccount(decryptText(params.encryptedPrivateKey, config.masterKey) as Hex);
    const client = this.client(params.chain);
    const balance = await client.getBalance({ address: account.address });
    if (balance === 0n) throw new PermanentChainError("The device wallet has no ETH.");

    // Arbitrum gas includes an L1 data component, so estimate instead of assuming 21000.
    const [fees, gas, nonce] = await Promise.all([
      client.estimateFeesPerGas(),
      client.estimateGas({ account, to: params.destination, value: 1n }),
      client.getTransactionCount({ address: account.address, blockTag: "pending" }),
    ]);
    const reserve = ((gas * fees.maxFeePerGas) * 12n) / 10n;
    if (balance <= reserve) throw new PermanentChainError("Balance does not cover the withdrawal gas.");

    const max = balance - reserve;
    const value = params.amountWei && params.amountWei < max ? params.amountWei : max;
    if (value <= 0n) throw new PermanentChainError("Invalid withdrawal amount.");

    const rawTx = await account.signTransaction({
      to: params.destination,
      value,
      gas,
      ...fees,
      nonce,
      chainId: CHAIN_CONFIGS[params.chain].chainId,
      type: "eip1559",
    });
    const txHash = keccak256(rawTx);
    const refused = await client.sendRawTransaction({ serializedTransaction: rawTx }).then(() => null, (err: unknown) => err);
    const outcome = await this.waitForReceipt(params.chain, txHash, this.confirmWaitMs);
    // The answer may be lost although the network took it: only the network says whether the money left.
    if (refused && outcome.state === "not_found") throw refused;
    if (outcome.state === "reverted") throw new Error(`Withdrawal reverted: ${txHash}`);
    return { txHash, amountWei: value, explorerUrl: this.explorerTxUrl(params.chain, txHash) };
  }
}
