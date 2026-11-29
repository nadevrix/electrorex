<p align="left">
  <img src="./docs/assets/electrorex-logo-light.png" alt="Electrorex Logo" width="260" />
</p>

# Electrorex — Hardware-to-Solana WaaS & Web3 Physical Billing

[![License: MIT](https://img.shields.io/badge/License-MIT-2ca866.svg)](./LICENSE)
[![Solana Devnet](https://img.shields.io/badge/Solana-Devnet-19724f.svg)](https://explorer.solana.com/address/27ujw8mnSokksbNTHzNpViYdNw4BzFyS6zzzrT4D1mNv?cluster=devnet)
[![Anchor 0.32.3](https://img.shields.io/badge/Anchor-0.32.3-111814.svg)](./programs/electrorex/src/lib.rs)

**Electrorex** is an open-source **Wallet-as-a-Service (WaaS), Web3 billing, and hardware-signing platform on Solana** built from the ground up for physical microcontrollers (`ESP8266`, `ESP32`, `Arduino`, `Raspberry Pi`).

Every physical microcontroller (`SP`) receives its **own Ed25519 Solana `device_wallet` and on-chain PDA**, signing real-world events (coin-acceptor sales, agricultural telemetry, actuators) on **Solana Devnet with `0 SOL` held on the chip** via a sponsored Fee Payer—while each client **Server** strictly isolates its API keys, HMAC webhooks, and RPC event streams.

---

## Solana Devnet Deployment Addresses

| Resource | Address / Signature | Verification |
| :--- | :--- | :--- |
| **Program ID (`electrorex`)** | `27ujw8mnSokksbNTHzNpViYdNw4BzFyS6zzzrT4D1mNv` | [View Program on Solana Explorer](https://explorer.solana.com/address/27ujw8mnSokksbNTHzNpViYdNw4BzFyS6zzzrT4D1mNv?cluster=devnet) |
| **ProgramData Account** | `4SuRsoSm2DCfnTstTEpwV7dMT4VsYff3oxGzP7kRc4eV` | [View ProgramData on Explorer](https://explorer.solana.com/address/4SuRsoSm2DCfnTstTEpwV7dMT4VsYff3oxGzP7kRc4eV?cluster=devnet) |
| **Devnet Deploy Transaction** | `3sxBj8Ubhgib4iKk1vtHPkFDtUehm8q17rbSrTwBmjxSsEftjgTaoHdDLYuaq7MVRBzzSLeqRrL3ZffWfHgm4QdE` | [View Deploy TX on Explorer](https://explorer.solana.com/tx/3sxBj8Ubhgib4iKk1vtHPkFDtUehm8q17rbSrTwBmjxSsEftjgTaoHdDLYuaq7MVRBzzSLeqRrL3ZffWfHgm4QdE?cluster=devnet) |
| **Deploy Authority / Fee Payer** | `4MPgyCNzk8oLrnu6owGCMdFLgK7fHoRXkGfXuyeQJte9` | [View Authority on Explorer](https://explorer.solana.com/address/4MPgyCNzk8oLrnu6owGCMdFLgK7fHoRXkGfXuyeQJte9?cluster=devnet) |

- **Live Demo (Web Dashboard):** https://electrorex-web.onrender.com
- **Live Gateway API (`/health`):** https://electrorex-gateway.onrender.com/health
- **Demo Video (`< 3 min`):** *(Add link in final hackathon submission form)*

---

## Why Electrorex?

Embedded electronics developers building vending machines, point-of-sale kiosks, IoT sensors, and robotics face three barriers when integrating Solana:
1. **Microcontrollers cannot run Rust Solana SDKs or manage gas balances.** An `ESP8266` (~80 KB RAM) needs lightweight `HTTP/WSS` + `HMAC-SHA256`, not RPC JSON-RPC signing stacks or funded SOL wallets per chip.
2. **Multi-tenant B2B teams manage multiple clients from one platform.** Each client (`cafeteria-centro`, `ganaderia-norte`) needs isolated REST API keys (`erx_live_...`), isolated HMAC webhooks, and a shared `Server Key` (`srv_live_...`)—yet **each individual microcontroller (`sp1`, `sp2`) must still sign as a distinct Solana identity** on-chain.
3. **Real-world machines bill in local currencies or sensor units before touching SPL tokens.** Electrorex lets chips submit free-form physical items, quantities, and units (`"CocaCola"`, `"2"`, `"Bs"` or `"vaca-042"`, `"38.5"`, `"°C"`), anchoring payload SHA-256 hashes on-chain via `sign_device_event` without forcing SPL ATA rent, while still supporting native SOL vaults (`sol_vault`), SOL/SPL payments, and owner-signed withdrawals.

### Core Capabilities

- **1 Server = 1 Isolated Client (`0 SOL`):** Logical multi-tenant container isolating `erx_live_...` API keys, HMAC-signed webhooks (`X-Electrorex-Signature`), `srv_live_...` hardware credentials, and scoped RPC feeds.
- **1 Microcontroller (`SP`) = 1 Unique Solana Wallet & PDA:** Creating `sp1` and `sp2` inside a Server generates encrypted Ed25519 keypairs (`AES-256-GCM`) and registers separate `DeviceAccount` PDAs on Solana Devnet. Even when sharing one `Server Key`, `sp1` signs on-chain with `wallet(sp1)` and `sp2` signs with `wallet(sp2)`.
- **Zero-SOL Hardware Signing (Fee Payer):** The Fastify gateway sponsors transaction fees so microcontrollers operate with `0 SOL`.
- **Dual Physical Transports:** Direct Wi-Fi (`ESP8266`, `ESP32`) over `HTTPS` / `WSS`, or wired USB-Serial (`Arduino`) bridged through `Raspberry Pi` (Python) or `Linux` (Node.js).
- **Interactive SDK Downloads:** Downloadable `.zip` libraries directly from the dashboard (`/v1/sdk/esp8266.zip`, `/v1/sdk/esp32.zip`, `/v1/sdk/raspberry-python.zip`, `/v1/sdk/linux-node.zip`) with pre-filled credentials and routes.
- **Owner-Only Custodial Controls:** Per-device Kill Switch, optional daily transaction cap (off by default), monotonic nonce anti-replay, strict idempotency (`(route, event_id)`), and owner-JWT-only SOL vault withdrawals.

---

## System Architecture

```mermaid
flowchart LR
    subgraph Hardware["Physical Layer (0 SOL on Chip)"]
        ESP["ESP8266 / ESP32\n(Wi-Fi HTTPS / WSS)"]
        ARD["Arduino / Sensors\n(USB-Serial UART)"]
        BRIDGE["Raspberry Pi / Linux\n(Python or Node Bridge)"]
        ARD --> BRIDGE
    end

    subgraph Cloud["Electrorex Platform (Fastify + Next.js + PostgreSQL)"]
        GW["Gateway API & WS\napps/gateway"]
        DB[("PostgreSQL\nEncrypted Ed25519 Keys\nMulti-Tenant Scopes")]
        WEB["Next.js Dashboard\napps/web"]
        GW <--> DB
        WEB <--> GW
    end

    subgraph Solana["Solana Devnet"]
        PROG["Anchor Program\n27ujw8...D1mNv"]
        PDA["DeviceAccount PDA\n+ sol_vault PDA"]
        PROG --> PDA
    end

    subgraph Client["Client Backend"]
        API["Scoped REST API\nBearer erx_live_..."]
        WH["HMAC Webhooks\nX-Electrorex-Signature"]
    end

    ESP -->|"Server Key / Device Secret + route"| GW
    BRIDGE -->|"Server Key + target SP route"| GW
    GW -->|"device_wallet signer + Fee Payer"| PROG
    GW --> WH
    API --> GW
```

---

## On-Chain Anchor Program (`programs/electrorex`)

Written in Rust with **Anchor 0.32.3** ([`programs/electrorex/src/lib.rs`](./programs/electrorex/src/lib.rs)), the program manages platform config, per-device PDAs, catalog SKUs, payment receipts, and SOL/SPL custody:

### Accounts (PDAs)
- **`PlatformConfig`** (`seeds = ["config"]`) — Global admin, treasury, fee basis points (`fee_bps`), and pause flag.
- **`DeviceAccount`** (`seeds = ["device", owner_authority, sha256(route)]`) — Links a physical route (`<user>/<server>/<sp>`) to its unique `device_wallet`, `payout_destination`, monotonic `device_nonce`, daily quota state, kill switch (`is_active`), and on-chain counters (`total_cash_sales`, `cash_tx_count`, `total_crypto_volume`).
- **`CatalogItemAccount`** (`seeds = ["item", device, sha256(sku)]`) — Optional on-chain catalog pricing in native SOL (`currency_mint = None`) or SPL tokens.
- **`PaymentReceipt`** (`seeds = ["receipt", device, order_id]`) & **`sol_vault`** (`seeds = ["sol_vault", device]`) — Escrow/receipt tracking for `PENDING_ACK` → `FULFILLED` physical actuation.

### Instructions (12 Total)
1. `initialize_platform` — One-time platform treasury & fee configuration.
2. `register_device` — Registers a microcontroller PDA bound to a unique `device_wallet` and `payout_destination`.
3. `set_device_policy` — Updates Kill Switch (`is_active`), daily cap (`max_daily_tx`), or `payout_destination`.
4. `upsert_item` — Creates or updates an on-chain catalog item (SOL or SPL).
5. `sign_device_event` — Requires `device_wallet` signature; validates kill switch, UTC daily window, and strictly monotonic nonce; emits `DeviceEventSigned` with `item_code`, `amount`, and `payload_hash` (SHA-256 of item, amount, free currency, and sensor JSON).
6. `execute_payment_sol` — Splits platform fee to `treasury` and locks net SOL into the device's `sol_vault` PDA.
7. `execute_payment_spl` — Splits SPL token fee (`anchor-spl`) and locks net tokens into the device's PDA-owned ATA.
8. `confirm_fulfillment` — Signed by `device_wallet` to attest physical actuation (`OrderFulfilled`).
9. `withdraw_sol` / `sweep_sol` — Owner withdrawal (to any address) or automated sweep (strictly to pre-authorized `payout_destination`) from `sol_vault` PDA using PDA signer seeds.
10. `withdraw_spl` / `sweep_spl` — Owner withdrawal or pre-authorized sweep of SPL tokens from the device vault ATA.

---

## Solana Libraries & Multi-Language SDKs

Electrorex uses Solana crates and SDKs across the on-chain program and off-chain gateway, paired with embedded/edge SDKs for physical hardware:

| Component | Path | Libraries & Technologies |
| :--- | :--- | :--- |
| **Solana Program (Rust)** | [`programs/electrorex`](./programs/electrorex/Cargo.toml) | `anchor-lang` (`0.32.3`), `anchor-spl` (`0.32.3`) |
| **Gateway & Signer (TS)** | [`apps/gateway`](./apps/gateway/package.json) | `@coral-xyz/anchor` (`0.32.1`), `@solana/web3.js` (`^1.98.0`), `@solana/spl-token` (`^0.4.12`), `bs58`, `fastify`, `@fastify/websocket`, `pg` |
| **Dashboard UI (Next.js)** | [`apps/web`](./apps/web/package.json) | Next.js 15 App Router, React 18, Tailwind CSS v4 |
| **Arduino / ESP SDK (C++)** | [`packages/sdk-arduino`](./packages/sdk-arduino/src/Electrorex.h) | `ElectrorexDevice` for `ESP8266`, `ESP32`, `Arduino` (EEPROM `boot_epoch`, built-in SHA-256 & HMAC-SHA256, Wi-Fi HTTP & USB-Serial) |
| **Python SDK & USB Bridge** | [`packages/sdk-python`](./packages/sdk-python/electrorex.py) | Zero-dependency stdlib `ElectrorexClient` + `pyserial` bridge (`raspberry_bridge_usb.py`) |
| **TypeScript SDK** | [`packages/sdk-ts`](./packages/sdk-ts/src/index.ts) | `@electrorex/sdk` (`ElectrorexClient` + HMAC webhook signature verification) |
| **Linux Serial Bridge** | [`packages/s1-bridge`](./packages/s1-bridge/src/index.ts) | `@electrorex/s1-bridge` (`serialport`, `ws` multiplexing multiple USB boards over WebSocket) |

---

## Monorepo Structure

```text
.
├── Anchor.toml                        # Anchor workspace & Devnet program configuration
├── Cargo.toml                         # Rust workspace manifest
├── LICENSE                            # MIT open-source license
├── render.yaml                        # Render Blueprint (PostgreSQL + Gateway + Web)
├── apps/
│   ├── gateway/                       # Fastify REST/WS Gateway, AES-256-GCM KMS, Solana Devnet signer
│   └── web/                           # Next.js 15 Institutional Dashboard & SDK Downloader
├── packages/
│   ├── s1-bridge/                     # Node.js USB-Serial -> WebSocket bridge
│   ├── sdk-arduino/                   # C++ Arduino IDE / PlatformIO library (ESP8266/ESP32/Serial)
│   ├── sdk-python/                    # Python client & Raspberry Pi USB-Serial bridge
│   └── sdk-ts/                        # TypeScript REST & Webhook verification SDK
├── programs/
│   └── electrorex/
│       ├── idl/electrorex.json        # Committed Anchor IDL
│       └── src/                       # Rust program (lib.rs, state.rs, helpers.rs, errors.rs, events.rs)
├── scripts/
│   ├── e2e-test.mjs                   # Full multi-tenant + Python + Solana Devnet RPC E2E suite
│   ├── run-local-e2e.sh               # Local solana-test-validator E2E runner
│   └── start-dev.sh                   # Starts Gateway (:4000) and Web (:3000)
├── supabase/migrations/001_init.sql   # PostgreSQL schema matching gateway runtime migrations
└── docs/                              # Architecture, protocol, custody, API, and UI specifications
```

---

## Quickstart & Local Setup

### Prerequisites
- **Node.js** `>= 20` and **pnpm** `>= 10`
- **PostgreSQL** `>= 14` running locally (or a remote PostgreSQL `DATABASE_URL`)
- **Python 3** (optional, required to run `packages/sdk-python` and the E2E suite's Python check)
- **Rust + Solana CLI + Anchor 0.32.3** (only needed if recompiling or redeploying the on-chain program)

### 1. Install Dependencies & Build
```bash
git clone https://github.com/nadevrix/electrorex.git
cd electrorex
pnpm install
pnpm build
```

### 2. Configure Database & Fee Payer
Create a local PostgreSQL database (matching [`apps/gateway/.env.example`](./apps/gateway/.env.example)):
```bash
psql -U postgres -c "CREATE USER electrorex WITH PASSWORD 'electrorex';"
psql -U postgres -c "CREATE DATABASE electrorex OWNER electrorex;"
```

Provide a funded **Solana Devnet Fee Payer keypair** either at `.secrets/devnet-deployer.json` or via `FEE_PAYER_SECRET_JSON` in `apps/gateway/.env`:
```bash
mkdir -p .secrets
solana-keygen new --no-bip39-passphrase -o .secrets/devnet-deployer.json
solana airdrop 2 $(solana-keygen pubkey .secrets/devnet-deployer.json) --url https://api.devnet.solana.com
```
> Gateway startup (`migrateDatabase()`) automatically creates all PostgreSQL tables and initializes the on-chain `PlatformConfig` PDA if needed.

### 3. Run Locally
```bash
./scripts/start-dev.sh
```
- **Dashboard Web:** `http://localhost:3000`
- **Gateway API & WebSocket:** `http://localhost:4000` (`/health`, `/v1/connect`)
- **SDK Downloads:** `http://localhost:3000/sdk`

### 4. Run Verification & Tests
```bash
# Rust unit tests for the Anchor program
pnpm test:rust

# Full End-to-End Test against live Solana Devnet RPC:
# Verifies ZIP SDKs, PostgreSQL auth, 2 isolated B2B Servers, unique per-SP wallets,
# Python & TS SDK event signing, Devnet tx signer verification, scoped APIs,
# HMAC webhooks, daily caps, and Kill Switch.
pnpm test:e2e
```

---

## Cloud Deployment (Render Blueprint)

Electrorex ships with a production [`render.yaml`](./render.yaml) defining:
1. **`electrorex-db`** — Managed PostgreSQL database.
2. **`electrorex-gateway`** — Fastify API & WebSocket service (`healthCheckPath: /health`), auto-generating `MASTER_KEY` and `SESSION_SECRET` (only `FEE_PAYER_SECRET_JSON` must be supplied in Render's secret environment variables).
3. **`electrorex-web`** — Next.js 15 frontend wired directly to `electrorex-gateway` over Render's private network via `/v1/[...path]` reverse proxy.

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/nadevrix/electrorex)

---

## Documentation Index

- [`AGENTS.md`](./AGENTS.md) — Quick system invariants and documentation map
- [`docs/01-vision-y-arquitectura.md`](./docs/01-vision-y-arquitectura.md) — B2B isolation (`1 Server = 1 Client`) & per-SP wallet topology
- [`docs/02-protocolo-hardware-y-seguridad.md`](./docs/02-protocolo-hardware-y-seguridad.md) — WSS/HTTP frame specification & HMAC-SHA256 security tiers
- [`docs/03-solana-program-y-custodia.md`](./docs/03-solana-program-y-custodia.md) — Anchor instructions, Fee Payer (`0 SOL` hardware), and custody model
- [`docs/04-plataforma-apis-y-sdks.md`](./docs/04-plataforma-apis-y-sdks.md) — REST endpoints (`/v1`), scoped API keys, and hardware SDKs
- [`docs/05-stack-tecnologico-y-roadmap.md`](./docs/05-stack-tecnologico-y-roadmap.md) — Tech stack and architecture decisions
- [`docs/06-glosario.md`](./docs/06-glosario.md) — Domain terminology
- [`docs/07-identidad-visual-y-ux.md`](./docs/07-identidad-visual-y-ux.md) — Visual identity & UI design system

---

## License

Released under the [MIT License](./LICENSE).
