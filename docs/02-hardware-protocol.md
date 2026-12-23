# 02 · Hardware Protocol & Security Model

This document is the **normative specification** of how devices (SPs), bridges and
the gateway talk to each other. SDKs (`packages/*`) and the gateway
(`apps/gateway`) MUST follow it byte-for-byte. If code and this document disagree,
one of them is a bug.

---

## 1. Identities

| Name | Format | Scope | Used by |
| :--- | :--- | :--- | :--- |
| **Route** | `<username>/<server>/<sp>` (each part `[a-z0-9_-]{1,24}`) | One device | Everything hardware-facing |
| **Device Secret** | `sec_live_<36 hex>` | One device | That device only |
| **Server Key** | `srv_live_<36 hex>` | Every device of a server | Wi-Fi fleets and USB/serial bridges |
| **API Key** | `erx_live_<40 hex>` | One server (REST, read/command) | The client's backend or dashboard |
| **Device wallet** | EVM address `0x…` | One device | On-chain identity (signer) |
| **Device ID** | `keccak256(abi.encode(owner, keccak256(utf8(route))))` | One device on-chain | Registry storage key |

A Server Key can act for **any** route inside its server; a Device Secret only for
its own route.

---

## 2. Signing levels

| Level | Hardware | Who signs the EIP-712 message | Trust model |
| :--- | :--- | :--- | :--- |
| **1 · `CUSTODIAL_HMAC`** (default) | Any board, on its own or through a bridge | The gateway, with the device key it generated and stores encrypted (AES-256-GCM). The device authenticates its requests with HMAC-SHA256. | The operator of the gateway holds the key. Works on the cheapest hardware, and is the only level with the full wallet (§3.6). |
| **2 · `EDGE_ECDSA`** | ESP32, Raspberry Pi, Linux | The device itself, with a secp256k1 key that never leaves it. The gateway is only a relayer. | Nobody but the device can produce its events. |

In both levels the relayer pays the gas. What a device buys or sends comes out of its own balance.

---

## 3. HTTP transport (`https://<gateway>/v1/hw/*`)

### 3.1 Authentication

Every hardware request carries the route:

```
X-Electrorex-Route: alice/vending-north/sp1
```

and **one** of the two credential modes below.

**Signed mode (recommended, used by every SDK).** The secret never travels.

```
X-Electrorex-Timestamp: 1767225600            # unix seconds
X-Electrorex-Signature: <64 lowercase hex>    # HMAC-SHA256(secret, canonical)
canonical = "<timestamp>.<METHOD>.<path>.<route>.<raw body>"
```

- `METHOD` is upper-case (`POST`, `GET`). `path` is the URL path without query
  string (e.g. `/v1/hw/events`). `raw body` is the exact bytes sent (empty string
  for `GET`).
- The gateway accepts timestamps within **±300 s** of its clock. Devices without
  RTC obtain the time with NTP or from `GET /v1/hw/time` (public, returns
  `{"now": <unix seconds>}`); every gateway response also carries an
  `X-Electrorex-Time` header.
- Replaying a signed request inside the window is harmless: events are idempotent
  on `(route, event_id)` and ACKs are idempotent on the command id. A signed request without
  `event_id` is known by its signature, so two identical ones in the same second count as one.

**Plain mode (testing only).** `X-Electrorex-Secret: <secret>` or
`Authorization: Bearer <secret>`. Only acceptable over TLS; meant for `curl`.

### 3.2 Endpoints

| Method & path | Purpose |
| :--- | :--- |
| `GET /v1/hw/time` | Public. Gateway clock. |
| `GET /v1/hw/identity` | Device identity: `route`, `device_id`, `device_wallet`, `owner`, `signing_mode`, `chain`, `chain_id`, `registry`, `last_nonce` (records), `account_impl`, `account_delegated`, `account_nonce` (intents), `server_time`. |
| `/v1/hw/wallet*` | The wallet of the device: balance, send, call, read, sign (§3.6). |
| `POST /v1/hw/events` | Record data (`RECORD_DATA`). |
| `POST /v1/hw/intents` | Call an approved contract (`CALL_CONTRACT`). |
| `GET /v1/hw/commands/poll` | Oldest pending, unexpired command, or `{"t":"NOOP"}`. |
| `POST /v1/hw/ack` | Acknowledge a command. |

### 3.3 `POST /v1/hw/events`

```json
{
  "event_id": "evt_01J9X8A1",
  "kind": "CASH_SALE",
  "subject": "slot-1",
  "value": "5.00",
  "unit": "BOB",
  "data": { "source": "COIN_ACCEPTOR", "pulses": 5 }
}
```

| Field | Rules |
| :--- | :--- |
| `event_id` | Optional but strongly recommended, `[A-Za-z0-9_.:-]{1,64}`. Idempotency key together with the route; if missing, the gateway takes it from the signature, or generates one in plain mode. |
| `kind` | `DEVICE_RECORD` (default, on-chain `1`) or `CASH_SALE` (on-chain `0`). |
| `subject` | UTF-8, 1–64 bytes, default `"event"`. On-chain as `keccak256(subject)`. |
| `value` | Decimal **string** matching `^-?\d{1,60}(\.\d{1,18})?$`, default `"0"`. Encoded losslessly as `int256 value` + `uint8 decimals` = number of fraction digits written (`"-3.25"` → `-325`, `2`; `"12"` → `12`, `0`). |
| `unit` | 1–16 printable ASCII chars, default `"UNIT"`. Stored on-chain as a string. |
| `data` | Optional JSON object (≤ 4 KB serialized). |
| `data_json` | Optional. The exact JSON text of `data`. If present it wins over `data`. |
| `signature`, `nonce`, `deadline` | Required only for `EDGE_ECDSA` (see §5). |

`payloadHash = keccak256(utf8(data_json))`, where `data_json` is the field as sent
or, if absent, `JSON.stringify(data ?? {})` computed by the gateway.

**Response** — `202 Accepted` when queued, `200 OK` when it is a replay of a known
`event_id`:

```json
{
  "status": "QUEUED",
  "event_id": "evt_01J9X8A1",
  "route": "alice/vending-north/sp1",
  "device_id": "0x…",
  "device_wallet": "0x…",
  "tx_hash": null,
  "explorer_url": null,
  "cached": false
}
```

Status lifecycle: `QUEUED → SUBMITTED → TX_CONFIRMED` or `FAILED`.
`OFFCHAIN_SIGNED` is used when the gateway runs without a registry/relayer
(local development): the EIP-712 signature is produced but nothing is sent.

### 3.4 `POST /v1/hw/intents` — calls to approved contracts

> For new devices prefer `POST /v1/hw/wallet/call` (§3.6), which needs no approved contract. Intents remain
> for devices that keep their own key and for servers restricted to their approved contracts.

Intents make the device call any contract **as itself**: through EIP-7702 the device wallet is
delegated to `ElectrorexDeviceAccount`, so the target contract sees `msg.sender = device wallet`.
The device can therefore hold tokens, have roles (e.g. `MINTER_ROLE`), approve, mint, pay… with
0 ETH, because the relayer pays the gas. Before each call the account checks the owner's policy in
the registry (device active + target allowed).

Same envelope as events (`event_id`, `subject`, `value`, `unit`, `data`/`data_json`) plus:

| Field | Rules |
| :--- | :--- |
| `contract_target` | Address of a contract linked to the server in the dashboard (this also allow-lists it on-chain). |
| `function_name` + `args` | Custodial devices: the gateway ABI-encodes the call with the stored ABI. The function must be in the contract's allow-list. |
| `call_data` | Edge devices: the exact ABI-encoded calldata (`0x…`) they signed. Its selector must be in the allow-list. |
| `signature`, `nonce`, `deadline` | Edge devices only: signature of the `Execute` message (§5). `nonce` is the **account nonce** (sequential, `account_nonce` in `/v1/hw/identity`). |
| `authorization` | Edge devices only, first intent only (while `account_delegated` is false): the EIP-7702 authorization `{"chain_id","address","nonce","r","s","y_parity"}` delegating the device wallet to `account_impl` with EOA nonce `0`. |

### 3.5 Commands

`GET /v1/hw/commands/poll` returns

```json
{ "t": "CMD", "id": "cmd_9f2c…", "action": "DISPENSE", "params": { "slot": 1 }, "expires_at": 1767225660 }
```

The device executes it only if `expires_at` is in the future, then calls
`POST /v1/hw/ack` with `{"id": "cmd_9f2c…", "status": "OK" | "FAILED" | "EXPIRED", "data": {…}}`.

### 3.6 Wallet (`/v1/hw/wallet*`)

The device is the user of its own wallet: it asks, the gateway signs with the key it keeps for that
device, and the relayer pays the gas. What the device spends comes out of its own balance, so the
owner has to fund its address first. Contracts, tokens and shops belong to third parties and need no
setup in the dashboard.

| Endpoint | Body | Result |
| :--- | :--- | :--- |
| `GET /v1/hw/wallet` | — | `{address, chain, chain_id, symbol, balance, balance_wei, access, daily_spend_limit, spent_today}` |
| `GET /v1/hw/wallet/tokens/:token` | — | `{token, symbol, decimals, balance, balance_raw}` |
| `POST /v1/hw/wallet/send` | `{to, amount, token?}` | Sends the native coin (no `token`, or `"ETH"`) or an ERC-20 token. |
| `POST /v1/hw/wallet/send-nft` | `{contract, token_id, to, quantity?}` | Sends an ERC-721 or ERC-1155 item. |
| `POST /v1/hw/wallet/call` | `{contract, function, args?, value?}` | Calls any contract: buy, sell, approve, mint, vote… `value` is the amount of native coin to pay. |
| `POST /v1/hw/wallet/read` | `{contract, function, args?}` | Reads a contract without a transaction → `{result}` |
| `POST /v1/hw/wallet/incoming` | `{amount, token?, since?}` | Has the wallet been paid? → `{paid, symbol, amount, received, since}`. The device keeps `since` and sends it back in the next question. |
| `POST /v1/hw/wallet/sign` | `{message}` | Signs a text message (EIP-191) → `{address, message, signature}` |
| `GET /v1/hw/wallet/actions/:event_id` | — | `{event_id, status, tx_hash, explorer_url, error}` |

- `token` is a contract address or the symbol of a token the gateway knows on that network (`"USDC"`).
- Amounts are decimal **strings** in whole units: `"0.01"`, `"5"`. Integers above 2^53 in `args` must
  be strings too.
- `function` is the Solidity signature: `"buy(uint256)"`. For reads add what it returns:
  `"priceOf(uint256) returns (uint256)"`.
- `send`, `send-nft` and `call` accept `event_id` (idempotency key) and `data`, and answer like
  `POST /v1/hw/events`: `202` once queued, then `SUBMITTED → TX_CONFIRMED | FAILED`. Ask for the final
  status at `actions/:event_id`, or read it from `TX_RESULT` or a webhook.
- Mistakes are reported right away with `400` and a readable reason: not enough balance, no contract at
  that address, or the reason the contract gave to reject the action. When the device still has queued
  actions this check is skipped, because the new one may depend on them (`approve`, then `buy`).
- To charge, ask `incoming` first without `since`, then every 2 seconds or so with the last one received. `paid`
  is `true` once `amount` has come in, and only once per payment. It compares balances, so it does not say who
  paid, and the wallet should not spend that same coin meanwhile.
- Several payments between two questions are counted one by one. Ten times the price or more at once counts as **one**: it is
  the owner loading the wallet, not ten customers.
- Without a relayer and contracts configured these endpoints answer `503`: a payment is never
  pretended.

**Limits set by the owner.** `access` is `OPEN` (any address, default for new devices) or `LINKED_ONLY`
(only the contracts and functions linked to the server). `daily_spend_limit` caps the native coin spent
in 24 hours; it does not cover ERC-20 tokens. The daily number of transactions, the gas per
transaction and the Kill Switch apply as well.

Devices that keep their own key (§5) cannot use these endpoints: the gateway has no key to sign with.

---

## 4. WebSocket transport (`wss://<gateway>/v1/connect`)

Used by devices that must receive commands in real time and by bridges that
multiplex several SPs over one connection.

```
device  → {"t":"AUTH_HELLO","route":"alice/vending-north/sp1","mode":"device"}
gateway → {"t":"AUTH_CHALLENGE","challenge":"<32 hex>","server_ts":1767225600}
device  → {"t":"AUTH_VERIFY","sig":"<hex HMAC-SHA256(secret, challenge + '.' + route)>"}
gateway → {"t":"AUTH_OK","route":"…","device_id":"0x…","device_wallet":"0x…",
           "signing_mode":"CUSTODIAL_HMAC","chain":"arbitrum-sepolia","chain_id":421614,
           "last_nonce":41,"server_ts":1767225600}
```

- `mode` is `device` (route = full SP route, secret = Device Secret or Server Key)
  or `server` (route = `<username>/<server>`, secret = Server Key).
- The challenge is single-use and expires after 60 s. `{"secret": "…"}` instead of
  `sig` is accepted for testing only.
- Once authenticated, `AUTH_HELLO`/`AUTH_VERIFY` are rejected with `ERR`: a bridge
  MUST NOT forward authentication frames coming from its serial devices.
- When the key that opened a connection is replaced, the gateway closes it with code `4003`.
- Unauthenticated sockets are closed after 30 s; any frame other than
  `AUTH_*`/`PING` before `AUTH_OK` is answered with `ERR`.

Frames after `AUTH_OK`:

| Direction | Frame |
| :--- | :--- |
| → gateway | `WALLET` — `"action": "send" \| "send-nft" \| "call"` plus the fields of the endpoint of the same name (§3.6) (+ `route` in server mode). |
| → gateway | `ASK` — a question that sends no transaction, see §4.1 (+ `route` in server mode). |
| → gateway | `SIGN_EVENT` — same fields as `POST /v1/hw/events` (+ `route` in server mode). |
| → gateway | `CALL_CONTRACT` — same fields as `POST /v1/hw/intents` (+ `route` in server mode). |
| → gateway | `ACK` — `{"t":"ACK","id":"cmd_…","status":"OK","data":{}}` (+ `route` in server mode). |
| → gateway | `PING` → `{"t":"PONG","ts":…}` (send every ≤ 30 s). |
| ← gateway | `CMD` — same body as the poll response, plus `route`. Pending commands are flushed right after `AUTH_OK`. |
| ← gateway | `TX_RESULT` — `{"t":"TX_RESULT","id":"<event_id>","route":"…","status":"…","tx":"0x…"|null,"explorer_url":…}`, once when queued and again when final. `status` is `REJECTED`, with the reason in `error`, when the action was not accepted. |
| ← gateway | `ANSWER` — the answer to an `ASK`, see §4.1. |
| ← gateway | `ERR` — `{"t":"ERR","error":"…"}`. |

### 4.1 Questions (`ASK` → `ANSWER`)

What a board without internet needs to know about its wallet, in lines small enough for 2 KB of RAM. A device
with its own connection can use the HTTP endpoints of §3.6 instead.

```
→ {"t":"ASK","id":"65537","ask":"balance","token":"USDC"}
← {"t":"ANSWER","id":"65537","value":"1.5"}
← {"t":"ANSWER","id":"65537","error":"Unknown token 'DOGE'. …"}
```

| `ask` | Other fields | `value` |
| :--- | :--- | :--- |
| `address` | — | Address of the wallet. |
| `balance` | `token?` | Balance in whole units: `"0.05"`. |
| `incoming` | `amount`, `token?`, `since?` | The new `since`. The answer also has `"paid": true \| false`. |
| `read` | `contract`, `function`, `args?` | What the contract returned. Lists come as JSON text. |
| `sign` | `message` | Signature (EIP-191). |
| `action` | `event_id` | Status of an action, or `UNKNOWN` if it never arrived. A failed one comes as `error`. |

- `id` is chosen by whoever asks and comes back unchanged. The rules of each question are those of its endpoint.
- `value` is always text, of at most 400 characters. A longer one is answered with an `error`.
- `"retry": true` beside an `error` means that the same question can work later: too many questions, or no
  connection. Questions count towards the same limit per minute as HTTP requests.
- A question is never queued. If the answer is lost, ask again: nothing is spent by asking.

---

## 5. Level 2: edge signatures (`EDGE_ECDSA`)

The device keeps its own secp256k1 key. When the SP is created in the dashboard,
the operator pastes the device's **address**; the gateway never sees the key.

1. At boot the device calls `GET /v1/hw/identity` (or reads `AUTH_OK`) to learn
   `device_id`, `chain_id`, `registry` and `last_nonce`.
2. For each event it picks `nonce = max(localNonce, last_nonce) + 1` and a
   `deadline` (unix seconds, recommended now + 1 h), and signs the EIP-712 message
   below.
3. It sends `signature` (`0x` + 128 hex `r‖s`, or 130 hex `r‖s‖v`), `nonce` and
   `deadline` with the event. When `v` is omitted the gateway recovers it by trying
   both parities against the registered device wallet; high-`s` signatures are
   normalized. Nonces must strictly increase; gaps are allowed.

Records use the registry domain `{ name: "ElectrorexRegistry", version: "2", chainId, verifyingContract: registry }`:

```
RecordEvent(bytes32 deviceId,uint8 kind,bytes32 subjectHash,int256 value,uint8 decimals,string unit,bytes32 payloadHash,uint64 nonce,uint256 deadline)
```

Intents use the device account domain `{ name: "ElectrorexDeviceAccount", version: "1", chainId, verifyingContract: device_wallet }`
with a single call `{ target: contract_target, value: 0, data: call_data }`:

```
Execute(bytes32 deviceId,Call[] calls,bytes32 payloadHash,uint256 nonce,uint256 deadline)Call(address target,uint256 value,bytes data)
```

All fields are derived exactly as in §3.3 / §3.4. Reference implementations:
`packages/sdk-ts` (`signEdgeEvent`), `packages/sdk-python` (`sign_edge_event`) and
`packages/sdk-arduino` (ESP32, `ElectrorexEdgeSigner`).

---

## 6. Field resilience rules

1. **Idempotency:** `(route, event_id)` is unique. A device that loses Wi-Fi before
   reading the response retries with the same `event_id`; only one transaction is
   ever sent.
2. **Fast acknowledgement:** ingestion answers in milliseconds with `202`; a worker
   submits and confirms the Arbitrum transaction asynchronously and reports the
   result via `TX_RESULT` and webhooks.
3. **Store-and-forward:** bridges keep unsent records (with their original `event_id`) and
   flush them in order when the link comes back. Payments are never stored (§7).
4. **Gas protection:** per-device daily caps (on by default), request rate limits per board
   and per address, and a per-device Kill Switch stop a malfunctioning device before it
   reaches the relayer.
5. **Command TTL:** commands carry `expires_at`; expired commands are never
   delivered and devices must refuse to execute them.

---

## 7. Serial line protocol (Arduino ⇄ bridge)

Boards without network (Arduino Uno/Nano/Mega, STM32, …) talk over a serial cable to
whoever lends them internet, one JSON object per line (`\n`-terminated, ≤ 512 bytes,
with `"t"` as the first key). The board never holds credentials.

| Who lends it | Program | Speed | Credentials it holds |
| :--- | :--- | :--- | :--- |
| A Wi-Fi module (ESP8266, ESP32), one per board | `ElectrorexDevice::giveInternetTo()`, example `WiFiModule` | 9600 baud, for the software serial of an Uno | Device Secret of that board |
| A computer, for one or many boards | `packages/bridge-node` or `packages/sdk-python/raspberry_bridge_usb.py` | 115200 baud over USB (configurable) | Server Key. Maps each port to a route: `--port /dev/ttyUSB0=alice/vending-north/sp1` |

Behind a computer, a board may override the SP of a single frame with `"sp":"sp2"` (same server).

| Direction | Line |
| :--- | :--- |
| board → bridge | `{"t":"WALLET","action":"send","event_id":"…","to":"0x…","amount":"0.01"}` (also `send-nft` and `call`) |
| board → bridge | `{"t":"ASK","id":"65537","ask":"balance"}` (every question of §4.1) |
| board → bridge | `{"t":"SIGN_EVENT","event_id":"…","kind":"CASH_SALE","subject":"slot-1","value":"5.00","unit":"BOB","data":{…}}` |
| board → bridge | `{"t":"CALL_CONTRACT","event_id":"…","contract_target":"0x…","function_name":"…","args":[…]}` |
| board → bridge | `{"t":"ACK","id":"cmd_…","status":"OK","data":{}}` |
| bridge → board | `CMD`, `TX_RESULT` and `ANSWER` frames (§4), without `route`, `explorer_url` and `cached`, which only take up memory of the board. |

Lines that are not valid JSON or carry `AUTH_*` types are dropped by the bridge.
The bridge keeps a store-and-forward queue of records while the gateway is unreachable. `WALLET` lines
MUST NOT wait in it for long: a payment that leaves hours later is worse than one that fails. The bridge
answers `TX_RESULT` with `FAILED` right away (`bridge-node`, `WiFiModule`) or after 60 s
(`raspberry_bridge_usb.py`). `ASK` lines never wait: without connection the answer is an `error` with
`"retry": true`. The Wi-Fi module keeps no queue: records are refused as well while it is offline.
