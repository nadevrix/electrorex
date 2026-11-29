import fs from "node:fs";
import bs58 from "bs58";
import { AnchorProvider, BN, Program, Wallet } from "@coral-xyz/anchor";
import {
  Connection,
  Keypair,
  LAMPORTS_PER_SOL,
  PublicKey,
  SystemProgram,
  Transaction,
} from "@solana/web3.js";
import { config } from "./config.js";
import { decryptBytes, encryptText, sha256Bytes } from "./crypto.js";
import { pool } from "./db.js";

export interface DeviceDbRow {
  id: string;
  user_id: string;
  server_id: string;
  slug: string;
  name: string;
  route: string;
  chip_type: string;
  device_wallet: string;
  encrypted_secret_key: string;
  device_pda: string;
  owner_authority: string;
  payout_destination: string;
  is_active: boolean;
  is_online: boolean;
  last_nonce: string | number;
  daily_limit_enabled: boolean;
  max_daily_tx: number;
}

export function explorerTxUrl(txHash: string): string {
  const cluster = config.solanaRpcUrl.includes("devnet") ? "?cluster=devnet" : "";
  return `https://explorer.solana.com/tx/${txHash}${cluster}`;
}

export function explorerAddrUrl(address: string): string {
  const cluster = config.solanaRpcUrl.includes("devnet") ? "?cluster=devnet" : "";
  return `https://explorer.solana.com/address/${address}${cluster}`;
}

export class SolanaService {
  public connection: Connection;
  public programId: PublicKey;
  public platformKeypair: Keypair;
  private programCache: Program | null = null;

  constructor() {
    this.connection = new Connection(config.solanaRpcUrl, "confirmed");
    this.programId = new PublicKey(config.programId);
    this.platformKeypair = this.loadPlatformKeypair();
  }

  private loadPlatformKeypair(): Keypair {
    const rawEnv = config.feePayerSecretJson.trim();
    if (rawEnv.length > 0) {
      if (rawEnv.startsWith("[")) {
        return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(rawEnv)));
      }
      return Keypair.fromSecretKey(bs58.decode(rawEnv));
    }
    if (fs.existsSync(config.deployerKeypairPath)) {
      return Keypair.fromSecretKey(
        Uint8Array.from(JSON.parse(fs.readFileSync(config.deployerKeypairPath, "utf8")))
      );
    }
    throw new Error(
      `Missing Fee Payer keypair: set FEE_PAYER_SECRET_JSON or provide ${config.deployerKeypairPath}`
    );
  }

  public getProgram(): Program {
    if (this.programCache) return this.programCache;
    if (!fs.existsSync(config.idlPath)) {
      throw new Error(`Anchor IDL not found at ${config.idlPath}`);
    }
    const idl = JSON.parse(fs.readFileSync(config.idlPath, "utf8"));
    const provider = new AnchorProvider(this.connection, new Wallet(this.platformKeypair), {
      commitment: "confirmed",
    });
    this.programCache = new Program(idl, provider);
    return this.programCache;
  }

  public getConfigPda(): PublicKey {
    return PublicKey.findProgramAddressSync([Buffer.from("config")], this.programId)[0];
  }

  public getDevicePda(owner: PublicKey, route: string): PublicKey {
    return PublicKey.findProgramAddressSync(
      [Buffer.from("device"), owner.toBuffer(), sha256Bytes(route)],
      this.programId
    )[0];
  }

  public getSolVaultPda(devicePda: PublicKey): PublicKey {
    return PublicKey.findProgramAddressSync(
      [Buffer.from("sol_vault"), devicePda.toBuffer()],
      this.programId
    )[0];
  }

  public generateEncryptedWallet(): {
    publicKey: string;
    encryptedSecretKey: string;
  } {
    const kp = Keypair.generate();
    return {
      publicKey: kp.publicKey.toBase58(),
      encryptedSecretKey: encryptText(Buffer.from(kp.secretKey), config.masterKey),
    };
  }

  public decryptWallet(encryptedSecretKey: string): Keypair {
    const raw = decryptBytes(encryptedSecretKey, config.masterKey);
    return Keypair.fromSecretKey(Uint8Array.from(raw));
  }

  public async ensurePlatformInitialized(): Promise<void> {
    const { rows } = await pool.query<{ value: string }>(
      "SELECT value FROM platform_settings WHERE key = 'platform_initialized'"
    );
    if (rows[0]?.value === "true") return;

    const program = this.getProgram();
    const configPda = this.getConfigPda();
    const info = await this.connection.getAccountInfo(configPda);
    if (info) {
      await pool.query(
        "INSERT INTO platform_settings (key, value) VALUES ('platform_initialized', 'true') ON CONFLICT (key) DO UPDATE SET value = 'true'"
      );
      return;
    }

    await program.methods
      .initializePlatform(150)
      .accountsPartial({
        admin: this.platformKeypair.publicKey,
        treasury: this.platformKeypair.publicKey,
        config: configPda,
        systemProgram: SystemProgram.programId,
      })
      .signers([this.platformKeypair])
      .rpc();

    await pool.query(
      "INSERT INTO platform_settings (key, value) VALUES ('platform_initialized', 'true') ON CONFLICT (key) DO UPDATE SET value = 'true'"
    );
  }

  private async sendAndConfirmPlatformTx(
    tx: Transaction,
    extraSigners: Keypair[] = []
  ): Promise<string> {
    const { blockhash, lastValidBlockHeight } =
      await this.connection.getLatestBlockhash("confirmed");
    tx.recentBlockhash = blockhash;
    tx.feePayer = this.platformKeypair.publicKey;
    tx.sign(this.platformKeypair, ...extraSigners);
    const sig = await this.connection.sendRawTransaction(tx.serialize(), {
      skipPreflight: false,
      preflightCommitment: "confirmed",
    });
    await this.connection.confirmTransaction(
      { signature: sig, blockhash, lastValidBlockHeight },
      "confirmed"
    );
    return sig;
  }

  public async registerDeviceOnChain(params: {
    route: string;
    deviceWallet: PublicKey;
    maxDailyTx?: number;
  }): Promise<{
    devicePda: string;
    ownerAuthority: string;
    txHash: string;
  }> {
    await this.ensurePlatformInitialized();
    const program = this.getProgram();
    const owner = this.platformKeypair.publicKey;
    const devicePda = this.getDevicePda(owner, params.route);
    const ix = await program.methods
      .registerDevice(
        Array.from(sha256Bytes(params.route)),
        params.route.slice(0, 64),
        params.deviceWallet,
        owner,
        params.maxDailyTx ?? 10000
      )
      .accountsPartial({
        ownerAuthority: owner,
        device: devicePda,
        systemProgram: SystemProgram.programId,
      })
      .instruction();

    const txHash = await this.sendAndConfirmPlatformTx(new Transaction().add(ix));
    return {
      devicePda: devicePda.toBase58(),
      ownerAuthority: owner.toBase58(),
      txHash,
    };
  }

  public async signDeviceEventOnChain(params: {
    device: DeviceDbRow;
    kind: "CASH_SALE" | "DEVICE_RECORD";
    itemCode: string;
    amountText: string;
    currency: string;
    dataObj: Record<string, unknown>;
    nonce: number;
  }): Promise<{ txHash: string; explorerUrl: string }> {
    const program = this.getProgram();
    const deviceKp = this.decryptWallet(params.device.encrypted_secret_key);
    const configPda = this.getConfigPda();
    const devicePda = new PublicKey(params.device.device_pda);
    const kindByte = params.kind === "CASH_SALE" ? 0 : 1;

    const numeric = Number(params.amountText);
    const amountInt =
      Number.isFinite(numeric) && numeric > 0 ? Math.round(numeric * 100) : 0;
    const payloadHash = Array.from(
      sha256Bytes(
        JSON.stringify({
          sp: params.device.slug,
          item: params.itemCode,
          amount: params.amountText,
          currency: params.currency,
          data: params.dataObj,
        })
      )
    );

    const ix = await program.methods
      .signDeviceEvent(
        kindByte,
        params.itemCode.slice(0, 32),
        new BN(amountInt),
        payloadHash,
        new BN(params.nonce)
      )
      .accountsPartial({
        deviceWallet: deviceKp.publicKey,
        config: configPda,
        device: devicePda,
      })
      .instruction();

    const txHash = await this.sendAndConfirmPlatformTx(new Transaction().add(ix), [deviceKp]);
    return { txHash, explorerUrl: explorerTxUrl(txHash) };
  }

  public async withdrawDeviceSol(params: {
    device: DeviceDbRow;
    destination: PublicKey;
    amountRaw?: string;
  }): Promise<{ txHash: string; amount: string; explorerUrl: string }> {
    const deviceKp = this.decryptWallet(params.device.encrypted_secret_key);
    const devicePda = new PublicKey(params.device.device_pda);
    const solVaultPda = this.getSolVaultPda(devicePda);

    const [walletLamports, vaultLamports] = await Promise.all([
      this.connection.getBalance(deviceKp.publicKey, "confirmed"),
      this.connection.getBalance(solVaultPda, "confirmed"),
    ]);

    const tx = new Transaction();
    const signers: Keypair[] = [];
    let withdrawn = 0n;

    if (vaultLamports > 0) {
      const program = this.getProgram();
      const ix = await program.methods
        .withdrawSol(new BN(vaultLamports.toString()))
        .accountsPartial({
          ownerAuthority: this.platformKeypair.publicKey,
          device: devicePda,
          solVault: solVaultPda,
          destination: params.destination,
          systemProgram: SystemProgram.programId,
        })
        .instruction();
      tx.add(ix);
      withdrawn += BigInt(vaultLamports);
    }

    if (walletLamports > 0) {
      const requested = params.amountRaw ? BigInt(params.amountRaw) : BigInt(walletLamports);
      const amt = requested > BigInt(walletLamports) ? BigInt(walletLamports) : requested;
      if (amt > 0n) {
        tx.add(
          SystemProgram.transfer({
            fromPubkey: deviceKp.publicKey,
            toPubkey: params.destination,
            lamports: Number(amt),
          })
        );
        signers.push(deviceKp);
        withdrawn += amt;
      }
    }

    if (withdrawn <= 0n) {
      throw new Error("No hay SOL disponible en la wallet de este microcontrolador");
    }

    const txHash = await this.sendAndConfirmPlatformTx(tx, signers);
    return { txHash, amount: withdrawn.toString(), explorerUrl: explorerTxUrl(txHash) };
  }

  public async getDeviceBalances(device: DeviceDbRow): Promise<{
    solLamports: string;
    solUi: string;
    onChainCashCount: string;
  }> {
    const deviceWallet = new PublicKey(device.device_wallet);
    const devicePda = new PublicKey(device.device_pda);
    const solVaultPda = this.getSolVaultPda(devicePda);

    const [walletLamports, vaultLamports] = await Promise.all([
      this.connection.getBalance(deviceWallet, "confirmed"),
      this.connection.getBalance(solVaultPda, "confirmed"),
    ]);
    const total = walletLamports + vaultLamports;

    let onChainCashCount = "0";
    try {
      const program = this.getProgram();
      const acc = await (
        program.account as Record<
          string,
          { fetch: (p: PublicKey) => Promise<Record<string, BN>> }
        >
      ).deviceAccount.fetch(devicePda);
      onChainCashCount = acc.cashTxCount.toString();
    } catch {
      // Ignore transient RPC lookup failure
    }

    return {
      solLamports: total.toString(),
      solUi: (total / LAMPORTS_PER_SOL).toFixed(4),
      onChainCashCount,
    };
  }
}
