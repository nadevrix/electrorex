<p align="left">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./docs/assets/logo-on-dark.svg" />
    <img src="./docs/assets/logo-on-light.svg" alt="Electrorex" width="340" />
  </picture>
</p>

# A wallet for every microcontroller

[![CI](https://github.com/nadevrix/electrorex/actions/workflows/ci.yml/badge.svg)](https://github.com/nadevrix/electrorex/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-2ca866.svg)](./LICENSE)
[![Live on Arbitrum Sepolia](https://img.shields.io/badge/Arbitrum_Sepolia-live-19724f.svg)](https://sepolia.arbiscan.io/address/0x40f78b3f78c7e0060f7b0dcbee954080036a40a6)
[![Solidity 0.8.28](https://img.shields.io/badge/Solidity-0.8.28-111814.svg)](./contracts/src)

Electrorex gives an ESP32, an ESP8266, an Arduino or a Raspberry Pi its own wallet on Arbitrum. The board pays, gets paid, buys, holds tokens and NFTs, calls any contract and signs messages. It never holds a key and never needs gas.

And you do not have to write its firmware: **Rex**, the AI assistant, turns one sentence into a working machine that you can test in 3D before you buy a single part.

[![The Electrorex home page](./docs/assets/screens/home.jpg)](https://electrorex.pages.dev)

## Try it in 3 minutes

No install, no wallet extension, no email, no real money.
The site is in English, with Spanish and Portuguese one click away (`EN · ES · PT`).

1. Open **[electrorex.pages.dev](https://electrorex.pages.dev)** and create an account: a username and a password.
2. Tell Rex what to build, for example *"Open the gate when someone pays 0.001 ETH"*, or pick one of the ready machines.
3. Press **Create this board**. It gets a real wallet on Arbitrum Sepolia, and the **Machine** tab shows the 3D scene, the parts to buy, where each wire goes, and the finished sketch.
4. Press **Do it for real on Arbitrum**: the page takes the place of the board and its wallet moves test ETH on-chain. Every action links to Arbiscan.

To run everything on your own computer instead, see [Run it locally](#run-it-locally).

![A gate that Rex designed from one sentence, opening in the 3D simulator when someone pays](./docs/assets/screens/machine.jpg)

## The problem

A wallet has to keep a key, build and sign transactions, hold ETH for gas and talk to a node. A person does that with an app and a click. A microcontroller has a few kilobytes of memory, no browser, and nobody next to it to press "confirm". So today machines do not take part in the on-chain economy: someone's server does it for them, with a shared key and custom glue code.

With Electrorex the board says what it wants, and the rest is done for it:

| Step | A person | A board with Electrorex |
| :--- | :--- | :--- |
| Decide | The person | The code on the board |
| Prepare the transaction | The website | The gateway |
| Confirm | A click | The limits set by its owner |
| Sign and send | Their wallet | The gateway, with that board's key |
| Gas | The person | Sponsored by a relayer |
| The purchase | Their balance | The board's own balance |

Shops, tokens and contracts need no changes. With EIP-7702 the board itself is `msg.sender`, so they see one more ordinary address.

## One line on the board

```cpp
#include <WiFi.h>
#include <Electrorex.h>

ElectrorexDevice board("https://electrorex.pages.dev", "alice/kiosks/entrance", "sec_live_...");

void setup() {
  WiFi.begin("wifi", "password");
  board.begin();

  auto order = board.wallet.call("0xStore...", "buy(uint256)", "[7]", "0.002");  // pays 0.002 ETH
  if (board.wallet.wait(order)) dispense();
}

void loop() { board.loop(); }
```

| | Arduino (ESP32, ESP8266) | Python (Raspberry Pi) |
| :--- | :--- | :--- |
| Balance | `wallet.balance("USDC")` | `wallet.balance("USDC")` |
| Pay | `wallet.send(shop, "0.01")` | `wallet.send(shop, "0.01")` |
| Pay with a token | `wallet.send(shop, "1.50", "USDC")` | `wallet.send(shop, "1.50", "USDC")` |
| Call a contract | `wallet.call(store, "buy(uint256)", "[7]", "0.002")` | `wallet.call(store, "buy(uint256)", [7], value="0.002")` |
| Get paid | `wallet.waitForPayment("0.01")` | `wallet.wait_for_payment("0.01")` |
| Read a contract (no transaction) | `wallet.read(store, "priceOf(uint256) returns (uint256)", "[7]", doc)` | `wallet.read(store, "priceOf(uint256) returns (uint256)", [7])` |
| Give away an NFT | `wallet.sendNft(collection, "42", winner)` | `wallet.send_nft(collection, 42, winner)` |
| Sign a message | `wallet.sign("door opened")` | `wallet.sign("door opened")` |

The same SDK exists in [Arduino](./packages/sdk-arduino), [Python](./packages/sdk-python) and [TypeScript](./packages/sdk-ts). A board without internet, such as an Arduino Uno, uses a small Wi-Fi module or a USB cable to a computer. Anything else that can send an HTTPS request can have a wallet too: the whole protocol is in [docs/02-hardware-protocol.md](./docs/02-hardware-protocol.md).

A mistake is rejected before anything is sent, with a reason a person can read: `Not enough ETH: the wallet has 0.001 and this needs 0.002`.

## Rex: say it, and it is built

> *My greenhouse: when the soil is dry, water it for 5 seconds and write the reading on the blockchain.*

1. **Rex designs the machine.** Which parts to buy, which pin each wire goes to, and the complete sketch for that board.
2. **You see it work.** A 3D scene runs the same rules as the sketch: press the button, dry the soil, pay.
3. **You run it for real before you own the hardware.** The page stands in for the board and uses its real wallet on Arbitrum Sepolia.

Rex also explains why a payment failed, and prepares limits, pauses, orders and approved contracts.

**How the AI is kept safe**

- **It only proposes.** Rex answers with a card; nothing changes until the owner presses its button.
- **It never writes code directly.** The model fills in a description of the machine (parts and rules). The gateway validates that description and generates the sketch, the wiring and the scene from it, so a wrong answer cannot turn into firmware that does something else.
- **It never sees a secret.** No wallet key and no board secret reaches the model; the gateway inserts the board's credentials into the sketch afterwards. Rex cannot move money.
- **It has a budget.** 100 messages per account per day and 2,000 in total.

The model is Claude Haiku 5.5 through the official Anthropic SDK. `CLAUDE_MODEL` selects another Claude model, and `AI_URL`, `AI_MODEL` and `AI_KEY` point Rex at any model that speaks the chat-completions format. The ready-made machines work with no model at all.

## How it works

```mermaid
flowchart LR
    ESP["ESP32 / ESP8266 / Raspberry Pi"] -->|"HTTPS or WebSocket, signed"| GW
    ARD["Arduino"] -->|"cable"| BR["Wi-Fi module<br/>or a computer"] --> GW
    ANY["Any other device or server"] -->|"HTTPS, signed"| GW
    WEB["Owner's dashboard"] --> GW
    subgraph Electrorex
      GW["Gateway<br/>limits · keys · queue"] <--> DB[("PostgreSQL")]
    end
    GW -->|"transaction, gas paid by the relayer"| W["Board's wallet<br/>EIP-7702 account"]
    subgraph Arbitrum
      W --> T["Shops, tokens, NFTs"]
      W -.->|"owner's rules"| R["ElectrorexRegistry"]
    end
```

1. The board asks for an action and signs the request with its secret (HMAC-SHA256). The secret is not the wallet key, and it is never sent over the network.
2. The gateway checks the owner's limits and the balance, and simulates the action. A failure is answered at once: `The action would fail: sold out.`
3. The gateway signs with that board's key, which it keeps encrypted, and a relayer submits the transaction and pays the gas. Through EIP-7702 the board's own address is `msg.sender`.
4. The board gets the result, and the owner sees it in the dashboard.

**The owner stays in control:** fund the wallet, withdraw from it, cap the ETH it can spend per day, restrict it to approved contracts, rotate its secret, or pause it.

**A payment is never sent twice.** Each action carries an `event_id`; the transaction is signed and stored before it is broadcast, so a server that stops halfway resends the same signed transaction. `pnpm test:cut` kills the server in the middle of a payment to prove it.

## Networks

The dashboard has a network switch. A network that the gateway has not opened stays visible, marked **Soon**, and cannot be selected.

| | Network | Status |
| :--- | :--- | :--- |
| **Testnet** | Arbitrum Sepolia | Live, with free test ETH |
| **Mainnet** | Arbitrum One | Soon: it opens after the audit and the items under [Limits](#limits) |

Deployed on Arbitrum Sepolia:

| Contract | Address |
| :--- | :--- |
| `ElectrorexRegistry`: who owns each board, and the owner's rules | [`0x40f78b3f78c7e0060f7b0dcbee954080036a40a6`](https://sepolia.arbiscan.io/address/0x40f78b3f78c7e0060f7b0dcbee954080036a40a6) |
| `ElectrorexDeviceAccount`: the EIP-7702 account every board wallet delegates to | [`0x54caec70ed8ee02785b768f37a7722f7063c95e2`](https://sepolia.arbiscan.io/address/0x54caec70ed8ee02785b768f37a7722f7063c95e2) |
| `DemoStore`: a third-party shop used in the examples | [`0xd9309547c396132480a150bbf3687f28ff1da1b8`](https://sepolia.arbiscan.io/address/0xd9309547c396132480a150bbf3687f28ff1da1b8) |

Neither core contract has an admin or an upgrade path, and neither holds funds. Mainnet is ready and waiting for its contracts: everything else (the switch, the per-network projects, the limits) already works the same on both networks. Arbitrum One opens the moment the addresses of its two contracts are written in the settings (`REGISTRY_ADDRESS_ARBITRUM_ONE` and `DEVICE_ACCOUNT_ADDRESS_ARBITRUM_ONE`); with only one of them, the gateway refuses to start. The steps are in [docs/03 §8](./docs/03-arbitrum-contratos-y-custodia.md).

## Run it locally

You need Node.js 22.13 or newer and pnpm 10 or newer. No accounts, no keys, no database to install.

```bash
pnpm install
pnpm dev:local    # a local chain, a demo store and the gateway
pnpm dev:web      # in another terminal: http://localhost:3000
```

Create an account, add a board and follow its steps. Paste its wallet address into the first terminal to fund it with play ETH; that terminal also prints the address of the demo store.

To point your own gateway at Arbitrum Sepolia, copy `.env.example` to `.env`, fill in the keys and run `pnpm dev`. The contracts above are reused: they have no owner. To publish on Cloudflare, run `pnpm deploy:cloudflare` ([docs/05](./docs/05-stack-tecnologico-y-roadmap.md), in Spanish).

## Tests

```bash
pnpm typecheck
pnpm test          # contracts (18), SDK (28) and gateway (87)
pnpm test:python   # Python SDK and USB bridge (32)
pnpm test:e2e      # a board buys, pays and signs against real contracts on a local chain

cd apps/gateway
pnpm test:edge     # the same gateway tests, through the Cloudflare request handler
pnpm test:cut      # kills the server in the middle of a payment: it is paid once
```

All of it runs on every push ([CI](./.github/workflows/ci.yml)).

## Repository

| Folder | What it is |
| :--- | :--- |
| `contracts` | The account of each board, the registry with its owner's rules, and a demo store |
| `apps/gateway` | The backend: API, limits, keys, transaction queue and Rex |
| `apps/web` | The website, the dashboard and the 3D scene |
| `apps/cloudflare` | Runs the gateway (a Durable Object) and the website on Cloudflare |
| `packages/sdk-arduino` | The SDK for ESP32, ESP8266 and Arduino |
| `packages/sdk-python` | The SDK for Raspberry Pi, and a USB bridge |
| `packages/sdk-ts` | The SDK for Node.js, and a client to manage many boards from a server |
| `packages/bridge-node` | A USB bridge for several boards |
| `docs` | [Hardware protocol](./docs/02-hardware-protocol.md) and [REST API](./docs/04-platform-api.md) in English; design documents in Spanish |

The dashboard says *board*, *project* and *order*; the API and the code say `device`, `server` and `command`.

## Limits

What this version does not do yet. Read it before trusting it with anything valuable.

- **Test network only.** The contracts have not been audited, and the key that encrypts the wallets lives in the server's environment instead of a key management service.
- **Custodial.** The gateway holds each board's key. That is what lets a tiny board have a wallet, and it means you trust whoever runs the gateway. The API also supports boards that keep their own key and sign on the device.
- **The daily limit counts ETH, not tokens.** A board that holds valuable tokens should be restricted to approved contracts.
- **Pausing is enforced by the gateway.** The approved-contracts list is enforced on-chain as well, for every sponsored action; the pause is not sent on-chain yet.
- **No cap on boards per account or on sponsored gas per day.** The relayer therefore holds only a small test balance.
- **Not run on real hardware yet.** The SDK and the sketches that Rex generates compile for ESP32, ESP8266 and Arduino AVR, and the protocol is covered by host tests, but nobody has flashed them onto a board so far.
- **No account recovery.** There is no email, so a lost password cannot be reset.

## How it was built

Electrorex was built by one person, with Claude Code as a pair programmer for most of the code and documentation, and with Claude Haiku 5.5 inside the product as Rex. The robot T-Rex of the cover and the artwork of the logo were generated with Google Gemini and then edited. The 3D objects and the short film on the home page are modelled and rendered with code ([`tools/art`](./tools/art)); the sources and licences of every image are in [`apps/web/public/art/CREDITS.txt`](./apps/web/public/art/CREDITS.txt).

## License

[MIT](./LICENSE)
