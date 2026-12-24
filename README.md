<p align="left">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./docs/assets/logo-on-dark.svg" />
    <img src="./docs/assets/logo-on-light.svg" alt="Electrorex" width="340" />
  </picture>
</p>

# A wallet for every microcontroller

[![License: MIT](https://img.shields.io/badge/License-MIT-2ca866.svg)](./LICENSE)
[![Arbitrum](https://img.shields.io/badge/Arbitrum-Sepolia-19724f.svg)](./contracts/src)
[![Solidity 0.8.28](https://img.shields.io/badge/Solidity-0.8.28-111814.svg)](./contracts/hardhat.config.ts)

**[Open Electrorex](https://electrorex.pages.dev)**: it runs on Arbitrum Sepolia, with free test money.

Electrorex gives an ESP32, an ESP8266, an Arduino or a Raspberry Pi its own wallet on Arbitrum. The board can pay, buy, sell, hold tokens and NFTs, use any contract and sign messages, like a person does with theirs. In its code, that is one line:

```cpp
#include <WiFi.h>
#include <Electrorex.h>

ElectrorexDevice board("https://your-gateway.example.com", "alice/kiosks/entrance", "sec_live_...");

void setup() {
  WiFi.begin("wifi", "password");
  board.begin();

  auto order = board.wallet.call("0xStore...", "buy(uint256)", "[7]", "0.002");  // pays 0.002 ETH
  if (board.wallet.wait(order)) dispense();
}

void loop() { board.loop(); }
```

## Say it, and Rex builds it

You do not need to know how to program. Rex, the assistant in the dashboard, turns a sentence into a machine:

> *My greenhouse: when the soil is dry, water it for 5 seconds and write the reading on the blockchain.*

1. **It prepares everything.** Which parts to buy, where each wire goes, and the program of the board with its key already inside.
2. **You see it working.** A 3D scene runs the same rules as the program: press the button, dry the soil, pay.
3. **You can do it for real before you have the board.** The page takes its place, with its wallet, and moves test money on Arbitrum.

Rex also explains why a payment failed, and prepares limits, pauses, orders and approved contracts. It only proposes: nothing changes until the owner accepts the card. It never sees a key or a secret and cannot take money out.

The model does not write the program. It fills in a description of the machine (parts and rules), which the gateway checks. The program, the wires and the scene come out of that description, so a wrong answer cannot become code that does something else. The model is `deepseek-v4.1-flash`, an open one, on [Adaption](https://adaptionlabs.ai); `AI_URL`, `AI_MODEL` and `AI_KEY` choose any other with the same kind of API. When the model takes only so many questions a minute, the rest wait in line. The ready machines work without any model.

## Why it is needed

A wallet has to keep a key, build and sign transactions, hold ETH for gas and talk to a node. A person does it with an app and a click. A microcontroller has a few kilobytes of memory, no browser, and nobody next to it to press "confirm".

So the board says what it wants, and Electrorex does the rest:

| Step | A person | A board with Electrorex |
| :--- | :--- | :--- |
| Decide | The person | The code of the board |
| Prepare the transaction | The website | The gateway |
| Confirm | A click | The limits set by its owner |
| Sign and send | Their wallet | The gateway, with the key of that board |
| Gas | The person | Paid by Electrorex |
| The purchase | Their balance | The balance of the board |

The shops, tokens and contracts belong to other people. Nothing has to be adapted for a board: they just see a normal address.

## What a board can do

| | Arduino (ESP32, ESP8266) | Python (Raspberry Pi) |
| :--- | :--- | :--- |
| Know its balance | `wallet.balance("USDC")` | `wallet.balance("USDC")` |
| Pay | `wallet.send(shop, "0.01")` | `wallet.send(shop, "0.01")` |
| Pay with a token | `wallet.send(shop, "1.50", "USDC")` | `wallet.send(shop, "1.50", "USDC")` |
| Use a contract | `wallet.call(store, "buy(uint256)", "[7]", "0.002")` | `wallet.call(store, "buy(uint256)", [7], value="0.002")` |
| Get paid | `wallet.waitForPayment("0.01")` | `wallet.wait_for_payment("0.01")` |
| Read a contract, free | `wallet.read(...)` | `wallet.read(...)` |
| Give away an NFT | `wallet.sendNft(collection, "42", winner)` | `wallet.send_nft(collection, 42, winner)` |
| Sign a message | `wallet.sign("door opened")` | `wallet.sign("door opened")` |

Boards without internet, such as an Arduino Uno, do the same through a small Wi-Fi module or a computer they are plugged into. For boards that run Node.js, the same SDK is in [TypeScript](./packages/sdk-ts).

Is your device not here? If it can send a web request, it can have a wallet: a server, a PLC, any microcontroller. Choose **Any other device or server** when you add it, and the dashboard gives you the messages to send. The whole protocol is in [docs/02](./docs/02-hardware-protocol.md).

There is one SDK, and it goes inside the board: from there it controls its wallet completely. Your website or app needs nothing from us. It meets the board on Arbitrum, through your contract or its address, as with any other wallet.

**The owner stays in control** from the dashboard: load the wallet, take the money out, set how much ETH the board can spend per day, limit it to approved contracts, or pause it.

## How it works

```mermaid
flowchart LR
    ESP["ESP32 / ESP8266 / Raspberry Pi"] -->|"HTTPS or WebSocket, signed"| GW
    ARD["Arduino"] -->|"cable"| BR["Wi-Fi module<br/>or a computer"] --> GW
    ANY["Any other device or server"] -->|"HTTPS, signed"| GW
    WEB["Dashboard of the owner"] --> GW
    subgraph Electrorex
      GW["Gateway<br/>limits · keys · queue"] <--> DB[("PostgreSQL")]
    end
    GW -->|"transaction, gas paid by the relayer"| W["Wallet of the board<br/>EIP-7702 account"]
    subgraph Arbitrum
      W --> T["Shops, tokens, NFTs"]
      W -.->|"rules of the owner"| R["ElectrorexRegistry"]
    end
```

1. The board asks for an action, signed with its secret. The secret is not the key of the wallet, and it never travels.
2. The gateway checks the limits and the balance and tries the action. A mistake is answered at once, in words: `The action would fail: sold out.`
3. It signs with the key of that board, kept encrypted, and a relayer sends it and pays the gas. With EIP-7702 the board is `msg.sender`, so every contract treats it as any other wallet.
4. The board gets the result, and the owner sees it in the dashboard.

Retrying the same action never pays twice, and each project is isolated from the others.

## Try it on your computer

You need Node.js 20.10 or newer and pnpm 10 or newer. No accounts, keys or real money.

```bash
pnpm install
pnpm dev:local    # a local network, a demo store and the gateway
pnpm dev:web      # in another terminal: http://localhost:3000
```

Create an account, add a board and follow its steps. Paste the address of its wallet in the first terminal to load it with play money. That terminal also shows the address of the demo store.

## Use it on Arbitrum Sepolia

1. Copy `.env.example` to `.env` and fill in the keys. Never commit them.
2. Deploy the two contracts: `DEPLOYER_PRIVATE_KEY=0x... pnpm --filter @electrorex/contracts deploy:sepolia`. The gateway finds their addresses on its own.
3. Start everything with `pnpm dev`.

To publish it on Cloudflare: `pnpm deploy:cloudflare`. Details in [docs/05](./docs/05-stack-tecnologico-y-roadmap.md).

## Tests

```bash
pnpm typecheck
pnpm test          # contracts, SDK and gateway
pnpm test:python
pnpm test:e2e      # a board buys, pays and signs on a local network

cd apps/gateway
pnpm test:edge     # the same tests, through what answers in Cloudflare
pnpm test:cut      # stops the server in the middle of a payment: it is paid once, never twice
```

## What is where

| Folder | What it is |
| :--- | :--- |
| `apps/gateway` | The backend: API, limits, keys and transactions |
| `apps/web` | The website, the dashboard and the 3D scene |
| `apps/cloudflare` | What runs the gateway and the website on Cloudflare |
| `apps/ai-bridge` | The step between the gateway and the model of Rex, in Neon Functions |
| `contracts` | The account of each board, the rules of its owner, and a demo store |
| `packages/sdk-arduino` | The SDK of the board, for ESP32, ESP8266 and Arduino |
| `packages/sdk-python` | The same SDK for Raspberry Pi, and a USB bridge |
| `packages/sdk-ts` | The same SDK for Node.js, and a client to manage many boards from a server |
| `packages/bridge-node` | USB bridge for several boards |
| `docs` | [Hardware protocol](./docs/02-hardware-protocol.md), [REST API](./docs/04-platform-api.md), and the design documents in Spanish |

## State of the project

It works on a test network. The contracts have not been audited, and the encryption key of the wallets lives in the environment of the server, so **do not use it with real money yet**. The daily limit counts ETH, not tokens. The programs that Rex prepares compile for ESP32, ESP8266 and Arduino, but they still have to be tried on more real boards.

## License

[MIT](./LICENSE)
