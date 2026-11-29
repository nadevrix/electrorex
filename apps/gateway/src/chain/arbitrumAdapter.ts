import fs from "node:fs";
import {
  createPublicClient,
  createWalletClient,
  encodeFunctionData,
  formatEther,
  http,
  isAddress,
  keccak256,
  toHex,
  verifyTypedData,
  type Abi,
  type Chain,
} from "viem";
import { generatePrivateKey, privateKeyToAccount, type PrivateKeyAccount } from "viem/accounts";
import { arbitrum, arbitrumSepolia } from "viem/chains";
import {
  CHAIN_CONFIGS,
  config,
  parseChainKey,
  type SupportedChainKey,
} from "../config/env.js";
import { decryptString, encryptText } from "../infra/crypto.js";
import type {
  ChainAdapter,
  ChainStatusInfo,
  DeviceBalanceState,
  DeviceChainContext,
  SubmitEventInput,
  SubmitEventResult,
} from "./types.js";

const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000" as const;

const VIEM_CHAINS: Record<SupportedChainKey, Chain> = {
  "arbitrum-sepolia": arbitrumSepolia,
  "arbitrum-one": arbitrum,
};

export const REGISTRY_EIP712_TYPES = {
  RegisterDevice: [
    { name: "routeHash", type: "bytes32" },
    { name: "owner", type: "address" },
    { name: "deviceWallet", type: "address" },
    { name: "policyNonce", type: "uint64" },
    { name: "deadline", type: "uint256" },
  ],
  RecordEvent: [
    { name: "routeHash", type: "bytes32" },
    { name: "kind", type: "uint8" },
    { name: "subjectHash", type: "bytes32" },
    { name: "numericValue", type: "uint256" },
    { name: "unit", type: "string" },
    { name: "payloadHash", type: "bytes32" },
    { name: "nonce", type: "uint64" },
    { name: "deadline", type: "uint256" },
  ],
  ExecuteIntent: [
    { name: "routeHash", type: "bytes32" },
    { name: "target", type: "address" },
    { name: "callDataHash", type: "bytes32" },
    { name: "payloadHash", type: "bytes32" },
    { name: "nonce", type: "uint64" },
    { name: "deadline", type: "uint256" },
  ],
} as const;

/**
 * Arbitrum EVM adapter backed by viem and ElectrorexRegistry.sol.
 */
export class ArbitrumAdapter implements ChainAdapter {
  private abiCache: Abi | null = null;
  private relayerAccount: PrivateKeyAccount | null = null;

  constructor() {
    if (config.relayerPrivateKey) {
      const normalized = config.relayerPrivateKey.startsWith("0x")
        ? config.relayerPrivateKey
        : `0x${config.relayerPrivateKey}`;
      if (/^0x[a-fA-F0-9]{64}$/.test(normalized)) {
        this.relayerAccount = privateKeyToAccount(normalized as `0x${string}`);
      }
    }
  }

  private getAbi(): Abi {
    if (this.abiCache) return this.abiCache;
    if (!fs.existsSync(config.registryAbiPath)) {
      throw new Error(`Registry ABI not found at ${config.registryAbiPath}`);
    }
    const parsed = JSON.parse(fs.readFileSync(config.registryAbiPath, "utf8")) as { abi: Abi };
    this.abiCache = parsed.abi;
    return this.abiCache;
  }

  private getPublicClient(chainKey: SupportedChainKey) {
    const net = CHAIN_CONFIGS[chainKey];
    return createPublicClient({
      chain: VIEM_CHAINS[chainKey],
      transport: http(net.rpcUrl),
    });
  }

  private getWalletClient(chainKey: SupportedChainKey, account: PrivateKeyAccount) {
    const net = CHAIN_CONFIGS[chainKey];
    return createWalletClient({
      account,
      chain: VIEM_CHAINS[chainKey],
      transport: http(net.rpcUrl),
    });
  }

  public getEip712Domain(chainKey: SupportedChainKey) {
    const net = CHAIN_CONFIGS[chainKey];
    return {
      name: "ElectrorexRegistry",
      version: "2",
      chainId: net.chainId,
      verifyingContract: net.registryAddress ?? ZERO_ADDRESS,
    } as const;
  }

  public generateWallet(publicAddressOverride?: string): {
    address: `0x${string}`;
    encryptedPrivateKey: string;
  } {
    if (publicAddressOverride) {
      if (!isAddress(publicAddressOverride)) {
        throw new Error("Dirección EVM inválida para dispositivo EDGE_ECDSA.");
      }
      return {
        address: publicAddressOverride as `0x${string}`,
        encryptedPrivateKey: "",
      };
    }

    const pk = generatePrivateKey();
    const account = privateKeyToAccount(pk);
    return {
      address: account.address,
      encryptedPrivateKey: encryptText(pk, config.masterKey),
    };
  }

  public isValidAddress(address: string): boolean {
    return isAddress(address);
  }

  public explorerAddressUrl(chainKey: SupportedChainKey, address: string): string {
    const net = CHAIN_CONFIGS[parseChainKey(chainKey)];
    return `${net.explorerBaseUrl}/address/${address}`;
  }

  public explorerTxUrl(chainKey: SupportedChainKey, txHash: string): string {
    const net = CHAIN_CONFIGS[parseChainKey(chainKey)];
    return `${net.explorerBaseUrl}/tx/${txHash}`;
  }

  public getChainStatus(chainKey: SupportedChainKey): ChainStatusInfo {
    const net = CHAIN_CONFIGS[parseChainKey(chainKey)];
    return {
      chain: net.key,
      name: net.name,
      chainId: net.chainId,
      explorerBaseUrl: net.explorerBaseUrl,
      registryAddress: net.registryAddress,
      liveEnabled: Boolean(net.registryAddress && this.relayerAccount),
      relayerAddress: this.relayerAccount?.address ?? null,
    };
  }

  public async verifyEdgeRecordSignature(params: {
    chain: SupportedChainKey;
    deviceWallet: `0x${string}`;
    route: string;
    kind: number;
    subject: string;
    numericValue: bigint;
    unit: string;
    payloadHash: `0x${string}`;
    nonce: number;
    deadline: number;
    signature: `0x${string}`;
  }): Promise<boolean> {
    const domain = this.getEip712Domain(params.chain);
    return verifyTypedData({
      address: params.deviceWallet,
      domain,
      types: REGISTRY_EIP712_TYPES,
      primaryType: "RecordEvent",
      message: {
        routeHash: keccak256(toHex(params.route)),
        kind: params.kind,
        subjectHash: keccak256(toHex(params.subject)),
        numericValue: params.numericValue,
        unit: params.unit,
        payloadHash: params.payloadHash,
        nonce: BigInt(params.nonce),
        deadline: BigInt(params.deadline),
      },
      signature: params.signature,
    });
  }

  private decryptDeviceAccount(device: DeviceChainContext): PrivateKeyAccount {
    if (!device.encrypted_secret_key) {
      throw new Error("Dispositivo sin llave privada custodiada (EDGE_ECDSA)");
    }
    const pk = decryptString(device.encrypted_secret_key, config.masterKey);
    return privateKeyToAccount(pk as `0x${string}`);
  }

  private async waitConfirmedReceipt(
    publicClient: ReturnType<ArbitrumAdapter["getPublicClient"]>,
    txHash: `0x${string}`
  ): Promise<void> {
    const receipt = await publicClient.waitForTransactionReceipt({ hash: txHash });
    if (receipt.status !== "success") {
      throw new Error(`Transacción revertida on-chain (${txHash})`);
    }
  }

  public async submitEvent(input: SubmitEventInput): Promise<SubmitEventResult> {
    const chainKey = parseChainKey(input.device.chain);
    const net = CHAIN_CONFIGS[chainKey];
    const domain = this.getEip712Domain(chainKey);
    const routeHash = keccak256(toHex(input.device.route));
    const subjectHash = keccak256(toHex(input.subject));
    const deadline = BigInt(input.edgeDeadline ?? Math.floor(Date.now() / 1000) + 1800);

    let callData: `0x${string}` = "0x";
    let deviceSig: `0x${string}`;

    if (input.action === "CALL_CONTRACT") {
      if (!input.contractCall) {
        throw new Error("CALL_CONTRACT requiere definición de contrato y función");
      }
      callData = encodeFunctionData({
        abi: input.contractCall.abiJson as Abi,
        functionName: input.contractCall.functionName,
        args: input.contractCall.args,
      });
      if (input.device.signing_mode === "EDGE_ECDSA") {
        if (!input.edgeSignature) throw new Error("Falta firma ECDSA del dispositivo");
        deviceSig = input.edgeSignature;
      } else {
        const deviceAcc = this.decryptDeviceAccount(input.device);
        deviceSig = await deviceAcc.signTypedData({
          domain,
          types: REGISTRY_EIP712_TYPES,
          primaryType: "ExecuteIntent",
          message: {
            routeHash,
            target: input.contractCall.target,
            callDataHash: keccak256(callData),
            payloadHash: input.payloadHash,
            nonce: BigInt(input.nonce),
            deadline,
          },
        });
      }
    } else if (input.device.signing_mode === "EDGE_ECDSA") {
      if (!input.edgeSignature) {
        throw new Error("Dispositivo EDGE_ECDSA requiere firma EIP-712");
      }
      deviceSig = input.edgeSignature;
    } else {
      const deviceAcc = this.decryptDeviceAccount(input.device);
      deviceSig = await deviceAcc.signTypedData({
        domain,
        types: REGISTRY_EIP712_TYPES,
        primaryType: "RecordEvent",
        message: {
          routeHash,
          kind: input.kind,
          subjectHash,
          numericValue: input.numericValue,
          unit: input.unit,
          payloadHash: input.payloadHash,
          nonce: BigInt(input.nonce),
          deadline,
        },
      });
    }

    // Honest off-chain signed result when registry contract or relayer is not yet configured
    if (!net.registryAddress || !this.relayerAccount) {
      return {
        status: "OFFCHAIN_SIGNED",
        txHash: null,
        explorerUrl: null,
        signature: deviceSig,
        registeredOnChain: input.device.onchain_registered,
      };
    }

    const abi = this.getAbi();
    const publicClient = this.getPublicClient(chainKey);
    const relayerClient = this.getWalletClient(chainKey, this.relayerAccount);
    const registryAddress = net.registryAddress;
    const ownerAcc = this.relayerAccount;
    const ownerAddress = isAddress(input.device.owner_address)
      ? (input.device.owner_address as `0x${string}`)
      : ownerAcc.address;
    const platformIsOwner = ownerAddress.toLowerCase() === ownerAcc.address.toLowerCase();

    let txHash: `0x${string}`;
    let registeredOnChain = input.device.onchain_registered;

    if (input.action === "CALL_CONTRACT" && input.contractCall) {
      if (!registeredOnChain) {
        const onChainDevice = (await publicClient.readContract({
          address: registryAddress,
          abi,
          functionName: "devices",
          args: [routeHash],
        })) as readonly [`0x${string}`, `0x${string}`, bigint, bigint, boolean, boolean];

        if (onChainDevice[5]) {
          registeredOnChain = true;
        } else {
          if (!platformIsOwner) {
            throw new Error(
              "El dispositivo tiene un owner externo; debe registrarse on-chain por su dueño antes de ejecutar contratos."
            );
          }
          const ownerSig = await ownerAcc.signTypedData({
            domain,
            types: REGISTRY_EIP712_TYPES,
            primaryType: "RegisterDevice",
            message: {
              routeHash,
              owner: ownerAddress,
              deviceWallet: input.device.device_wallet as `0x${string}`,
              policyNonce: 0n,
              deadline,
            },
          });
          const regTx = await relayerClient.writeContract({
            address: registryAddress,
            abi,
            functionName: "registerDeviceWithSig",
            args: [
              routeHash,
              input.device.route,
              ownerAddress,
              input.device.device_wallet as `0x${string}`,
              deadline,
              ownerSig,
            ],
          });
          await this.waitConfirmedReceipt(publicClient, regTx);
          registeredOnChain = true;
        }
      }

      const whitelisted = (await publicClient.readContract({
        address: registryAddress,
        abi,
        functionName: "contractWhitelist",
        args: [routeHash, input.contractCall.target],
      })) as boolean;

      if (!whitelisted) {
        if (!platformIsOwner) {
          throw new Error("El contrato destino no está autorizado en whitelist por el owner.");
        }
        const wlTx = await relayerClient.writeContract({
          address: registryAddress,
          abi,
          functionName: "setContractWhitelist",
          args: [routeHash, input.contractCall.target, true],
        });
        await this.waitConfirmedReceipt(publicClient, wlTx);
      }

      txHash = await relayerClient.writeContract({
        address: registryAddress,
        abi,
        functionName: "executeContractIntentWithSig",
        args: [
          routeHash,
          input.contractCall.target,
          callData,
          input.payloadHash,
          BigInt(input.nonce),
          deadline,
          deviceSig,
        ],
      });
    } else if (!registeredOnChain) {
      if (!platformIsOwner) {
        throw new Error(
          "El dispositivo tiene un owner externo; debe registrarse on-chain por su dueño antes del primer evento."
        );
      }
      const ownerSig = await ownerAcc.signTypedData({
        domain,
        types: REGISTRY_EIP712_TYPES,
        primaryType: "RegisterDevice",
        message: {
          routeHash,
          owner: ownerAddress,
          deviceWallet: input.device.device_wallet as `0x${string}`,
          policyNonce: 0n,
          deadline,
        },
      });

      txHash = await relayerClient.writeContract({
        address: registryAddress,
        abi,
        functionName: "bootstrapAndRecordEventWithSig",
        args: [
          routeHash,
          input.device.route,
          ownerAddress,
          input.device.device_wallet as `0x${string}`,
          deadline,
          ownerSig,
          input.kind,
          subjectHash,
          input.numericValue,
          input.unit,
          input.payloadHash,
          BigInt(input.nonce),
          deadline,
          deviceSig,
        ],
      });
      registeredOnChain = true;
    } else {
      txHash = await relayerClient.writeContract({
        address: registryAddress,
        abi,
        functionName: "recordEventWithSig",
        args: [
          routeHash,
          input.kind,
          subjectHash,
          input.numericValue,
          input.unit,
          input.payloadHash,
          BigInt(input.nonce),
          deadline,
          deviceSig,
        ],
      });
    }

    await this.waitConfirmedReceipt(publicClient, txHash);
    return {
      status: "TX_CONFIRMED",
      txHash,
      explorerUrl: this.explorerTxUrl(chainKey, txHash),
      signature: deviceSig,
      registeredOnChain,
    };
  }

  public async getDeviceState(device: DeviceChainContext): Promise<DeviceBalanceState> {
    const chainKey = parseChainKey(device.chain);
    const net = CHAIN_CONFIGS[chainKey];

    if (!isAddress(device.device_wallet)) {
      return {
        chain: chainKey,
        chainId: net.chainId,
        ethWei: "0",
        ethFormatted: "0.0000",
        onChainNonce: "0",
        isRegisteredOnChain: false,
        isActiveOnChain: true,
      };
    }

    const publicClient = this.getPublicClient(chainKey);
    let wei = 0n;
    let onChainNonce = "0";
    let isRegisteredOnChain = device.onchain_registered;
    let isActiveOnChain = true;

    try {
      wei = await publicClient.getBalance({ address: device.device_wallet as `0x${string}` });
      if (net.registryAddress) {
        const abi = this.getAbi();
        const routeHash = keccak256(toHex(device.route));
        const res = (await publicClient.readContract({
          address: net.registryAddress,
          abi,
          functionName: "devices",
          args: [routeHash],
        })) as readonly [`0x${string}`, `0x${string}`, bigint, bigint, boolean, boolean];
        onChainNonce = res[2].toString();
        isActiveOnChain = res[4];
        isRegisteredOnChain = res[5];
      }
    } catch {
      // Transient RPC failures should not break dashboard reads
    }

    return {
      chain: chainKey,
      chainId: net.chainId,
      ethWei: wei.toString(),
      ethFormatted: Number(formatEther(wei)).toFixed(4),
      onChainNonce,
      isRegisteredOnChain,
      isActiveOnChain,
    };
  }

  public async withdrawDeviceNative(params: {
    device: DeviceChainContext;
    destination: `0x${string}`;
    amountWei?: string;
  }): Promise<{ txHash: string; amountWei: string; ethFormatted: string; explorerUrl: string }> {
    const chainKey = parseChainKey(params.device.chain);
    const deviceAcc = this.decryptDeviceAccount(params.device);
    const publicClient = this.getPublicClient(chainKey);
    const walletClient = this.getWalletClient(chainKey, deviceAcc);

    const balance = await publicClient.getBalance({ address: deviceAcc.address });
    if (balance === 0n) {
      throw new Error("La wallet EVM del microcontrolador tiene 0 ETH disponible");
    }

    const gasPrice = await publicClient.getGasPrice();
    const gasLimit = 21000n;
    const gasReserve = gasPrice * gasLimit * 2n;
    if (balance <= gasReserve) {
      throw new Error("Saldo insuficiente para cubrir el gas mínimo de retiro en Arbitrum");
    }

    const maxSendable = balance - gasReserve;
    const requested = params.amountWei ? BigInt(params.amountWei) : maxSendable;
    const value = requested > maxSendable ? maxSendable : requested;
    if (value <= 0n) {
      throw new Error("Monto de retiro inválido");
    }

    const txHash = await walletClient.sendTransaction({
      to: params.destination,
      value,
      gas: gasLimit,
    });
    await this.waitConfirmedReceipt(publicClient, txHash);

    return {
      txHash,
      amountWei: value.toString(),
      ethFormatted: Number(formatEther(value)).toFixed(6),
      explorerUrl: this.explorerTxUrl(chainKey, txHash),
    };
  }
}
