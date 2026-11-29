<p align="left">
  <img src="./docs/assets/electrorex-logo-light.png" alt="Electrorex Logo" width="260" />
</p>

# Electrorex — Hardware-to-Arbitrum EVM WaaS & Smart Contract Bridge

[![License: MIT](https://img.shields.io/badge/License-MIT-2ca866.svg)](./LICENSE)
[![Arbitrum EVM](https://img.shields.io/badge/Arbitrum-Sepolia%20%26%20One-19724f.svg)](./contracts/src/ElectrorexRegistry.sol)
[![Solidity 0.8.28](https://img.shields.io/badge/Solidity-0.8.28-111814.svg)](./contracts/hardhat.config.ts)

**Electrorex** is an open-source **Wallet-as-a-Service (WaaS), decentralized event registry, and Smart Contract execution bridge on Arbitrum** designed from the ground up for physical microcontrollers (`ESP8266`, `ESP32`, `Arduino`, `Raspberry Pi`).

Every physical microcontroller (`SP`) receives its **own EVM wallet (`0x...`) at `$0.00` creation and `$0.00` maintenance cost**, enabling lightweight chips to decentralize real-world events (`RECORD_DATA`), execute functions on client-owned Arbitrum contracts (`CALL_CONTRACT`), and receive remote commands (`CMD → ACK`) while operating with **`0 ETH` held on the chip**.

---

## Why Electrorex?

Embedded electronics developers building autonomous vending machines, industrial telemetry nodes, smart meters, and RWA hardware systems face three barriers when integrating Web3:

1. **Microcontrollers cannot run EVM signing stacks or manage gas.** An `ESP8266` (~80 KB RAM) needs lightweight `HTTPS / WSS` + `HMAC-SHA256`, while capable nodes (`ESP32` / `Raspberry Pi`) can optionally sign `EIP-712` directly in hardware (`EDGE_ECDSA`) with gas sponsored by the Relayer.
2. **B2B teams manage multiple clients from one platform.** Each client **Server** (`maquinas-norte`, `energia-planta`) isolates REST API Keys (`erx_live_...`), HMAC Webhooks, linked Arbitrum contracts, and `Server Key` (`srv_live_...`)—yet each physical `SP` (`sp1`, `sp2`) signs under its own distinct EVM `0x...` address.
3. **Zero on-chain bloat on creation.** In EVM (Arbitrum Sepolia & Arbitrum One), generating `0x...` addresses has zero account rent, and `ElectrorexRegistry.sol` supports lazy first-event bootstrap (`bootstrapAndRecordEventWithSig`).

### Core Capabilities

- **1 Server = 1 Isolated Client (`$0.00`):** Logical multi-tenant container isolating `erx_live_...` API keys, HMAC webhooks (`X-Electrorex-Signature`), `srv_live_...` hardware credentials, Arbitrum network selection, and custom client contracts.
- **1 Microcontroller (`SP`) = 1 Unique EVM Wallet (`0x...`):** Supports **Level 1 (`CUSTODIAL_HMAC`)** for `ESP8266`/`Arduino` and **Level 2 (`EDGE_ECDSA`)** for edge-signed `ESP32`/`Raspberry Pi` nodes.
- **`0 ETH` on Hardware (EIP-712 Relayer):** Hardware nodes never pay gas; the Fastify gateway queues requests in `<50 ms` (`202 ACCEPTED`) and a background worker submits/confirms transactions in Arbitrum.
- **Programmable Client Contracts (`CALL_CONTRACT`):** Link client Arbitrum contracts (ABI + function whitelist) so hardware triggers on-chain logic safely via `executeContractIntentWithSig`.
- **Dual Transports & Interactive SDK ZIPs:** Direct Wi-Fi (`HTTPS` / `WSS`) or USB-Serial bridges (`Raspberry Pi` Python / `Linux` Node.js), downloadable directly from `/sdk` (`/v1/sdk/*.zip`).

---

## System Architecture

```mermaid
flowchart LR
    subgraph Hardware["Physical Layer (0 ETH on Chip)"]
        ESP["ESP8266 / ESP32\n(Wi-Fi HTTPS / WSS)"]
        ARD["Arduino / Sensors\n(USB-Serial UART)"]
        BRIDGE["Raspberry Pi / Linux\n(Python or Node Bridge)"]
        ARD --> BRIDGE
    end

    subgraph Cloud["Electrorex Modular Monolith (apps/gateway + apps/web)"]
        GW["Gateway API, WSS & Worker\ntransport → modules → chain → infra"]
        DB[("Neon PostgreSQL\nMulti-Tenant Scopes & TX Queue")]
        WEB["Next.js 15 Dashboard\nMobile-First 360px+"]
        GW <--> DB
        WEB <--> GW
    end

    subgraph Arbitrum["Arbitrum Sepolia / Arbitrum One"]
        REG["ElectrorexRegistry.sol\nEIP-712 Lazy Bootstrap & Events"]
        TARGET["Client Smart Contracts\n(Owner Whitelisted)"]
        REG --> TARGET
    end

    subgraph Client["Client Backend / ERP"]
        API["Scoped REST API\nBearer erx_live_..."]
        WH["HMAC Webhooks\nX-Electrorex-Signature"]
    end

    ESP -->|"Server Key / Device Secret + route"| GW
    BRIDGE -->|"Server Key + target SP route"| GW
    GW -->|"EIP-712 Relayer (0 ETH on chip)"| REG
    GW --> WH
    API --> GW
```

---

## Monorepo Structure

```text
.
├── AGENTS.md                        # System invariants & documentation map
├── CONTRIBUTING.md                  # Open-source contribution rules
├── SECURITY.md                      # Responsible vulnerability reporting
├── LICENSE                          # MIT open-source license
├── render.yaml                      # Render Blueprint (Virginia + external Neon DB)
├── contracts/                       # Solidity contracts (Hardhat + viem, Foundry-compatible layout)
│   ├── abi/ElectrorexRegistry.json  # Exported ABI consumed by gateway
│   ├── src/ElectrorexRegistry.sol   # Core EIP-712 registry & delegated intent router
│   └── test/                        # EVM unit tests
├── apps/
│   ├── gateway/                     # Layered Modular Monolith (transport, modules, chain, infra)
│   └── web/                         # Mobile-first Next.js 15 Dashboard & SDK Downloader
├── packages/
│   ├── s1-bridge/                   # Node.js USB-Serial -> WebSocket bridge
│   ├── sdk-arduino/                 # C++ Arduino IDE / PlatformIO library (ESP8266/ESP32/Serial)
│   ├── sdk-python/                  # Zero-dep Python client & Raspberry Pi USB-Serial bridge
│   └── sdk-ts/                      # TypeScript REST & Webhook verification SDK
├── scripts/
│   ├── e2e-test.mjs                 # Multi-tenant + Python + Arbitrum E2E suite
│   └── start-dev.sh                 # Local Gateway (:4000) + Web (:3000)
├── supabase/migrations/             # PostgreSQL schemas (001_init.sql + 002_arbitrum_v2.sql)
└── docs/                            # Technical specifications (01..07)
```

---

## Quickstart & Local Setup

### Prerequisites
- **Node.js** `>= 20` and **pnpm** `>= 10`
- **PostgreSQL** `>= 14` locally or a **Neon** database connection string (`DATABASE_URL`)
- **Python 3** (optional, for `packages/sdk-python` and E2E Python checks)

### 1. Install Dependencies & Build
```bash
pnpm install
pnpm build
```

### 2. Configure Environment
Copy `.env.example` to `.env` (never commit `.env` or private keys):
```bash
cp .env.example .env
```
To test live transactions on **Arbitrum Sepolia** (Chain ID `421614`), you can point `ELECTROREX_REGISTRY_SEPOLIA` at the official deployed contract [`0xd5acc458ebce052339491ef8f4c86e41897a02e0`](https://sepolia.arbiscan.io/address/0xd5acc458ebce052339491ef8f4c86e41897a02e0) (or deploy your own via `pnpm --filter @electrorex/contracts deploy:sepolia`) and set `RELAYER_PRIVATE_KEY`. Without live RPC credentials, the gateway still signs valid `EIP-712` payloads locally (`OFFCHAIN_SIGNED`).

### 3. Run Locally
```bash
./scripts/start-dev.sh
```
- **Web Dashboard:** `http://localhost:3000`
- **Gateway API & WebSocket:** `http://localhost:4000` (`/health`, `/v1/connect`)
- **SDK Downloads:** `http://localhost:3000/sdk`

### 4. Run Tests
```bash
# Solidity EVM contract tests (Hardhat + viem)
pnpm test:contracts

# Modular Gateway unit & integration tests
pnpm test:gateway

# Full local E2E (requires Gateway running on :4000)
pnpm test:e2e
```

---

## Documentation Index

- [`AGENTS.md`](./AGENTS.md) — System invariants and quick orientation
- [`docs/01-vision-y-arquitectura.md`](./docs/01-vision-y-arquitectura.md) — Multi-tenant hierarchy & hardware-to-Arbitrum flows
- [`docs/02-protocolo-hardware-y-seguridad.md`](./docs/02-protocolo-hardware-y-seguridad.md) — `HTTPS/WSS`, Level 1 HMAC vs Level 2 Edge ECDSA, `CMD/ACK`
- [`docs/03-arbitrum-contratos-y-custodia.md`](./docs/03-arbitrum-contratos-y-custodia.md) — `ElectrorexRegistry.sol`, `$0.00` EVM wallets & role separation
- [`docs/04-plataforma-apis-y-sdks.md`](./docs/04-plataforma-apis-y-sdks.md) — Modular monolith layers, `/v1` APIs & SDKs
- [`docs/05-stack-tecnologico-y-roadmap.md`](./docs/05-stack-tecnologico-y-roadmap.md) — Stack, Neon + Render (`virginia`) deployment & roadmap
- [`docs/06-glosario.md`](./docs/06-glosario.md) — Domain glossary
- [`docs/07-identidad-visual-y-ux.md`](./docs/07-identidad-visual-y-ux.md) — Mobile-first UI system & visual assets

---

## License

Released under the [MIT License](./LICENSE).
