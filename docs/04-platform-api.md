# 04 · Platform REST API, Webhooks & SDKs

Base URL: `https://<gateway>` (local: `http://localhost:4000`). All bodies are JSON.
Errors always have the shape `{"error": "<human readable message>"}` with a
4xx/5xx status.

Hardware endpoints (`/v1/hw/*`, `/v1/connect`) are specified in
[02-hardware-protocol.md](./02-hardware-protocol.md).

---

## 1. Authentication

| Credential | Header | Can do |
| :--- | :--- | :--- |
| **Session token** (dashboard owner) | `Authorization: Bearer <token>` | Everything on the account. Tokens expire after 7 days. |
| **API Key** `erx_live_…` | `Authorization: Bearer erx_live_…` | Read its server, its devices, their wallets and events; send commands; pause a board and lower its limits, but not undo it; manage webhooks; create devices, and read the secret of each one only in that answer. **Never** sees any other secret (Server Key, secrets of existing devices, webhook secrets), cannot create servers/API keys/contracts, cannot change spending limits or move funds. |

| Method & path | Body | Response |
| :--- | :--- | :--- |
| `POST /v1/auth/register` | `{username, password}` (username `[a-z0-9_-]{3,24}`, password ≥ 8 chars) | `201 {token, user:{id, username}}` |
| `POST /v1/auth/login` | `{username, password}` | `{token, user}` |
| `GET /v1/auth/me` | — | `{user:{id, username, scopedServerId, scopedServerSlug}}` |

---

## 2. Resources

### Servers
| Method & path | Notes |
| :--- | :--- |
| `GET /v1/servers` | `{servers:[{id, slug, name, chain, chain_id, is_active, created_at, device_count, online_count}]}` |
| `POST /v1/servers` | Owner only. `{name, slug?, chain?}` → `201 {server, serverKey, routePrefix}`. The Server Key is shown once here and on the server page. |
| `GET /v1/servers/:slug` | `{server, chainStatus, routePrefix, serverKey?, devices:[Device], contracts:[Contract]}` (`serverKey` and `devices[].deviceSecret` only for the owner session). |
| `POST /v1/servers/:slug/rotate-key` | Owner only. `{serverKey}`; the old key stops working immediately. |

### Devices (SPs)
`Device` = `{id, slug, name, route, chip_type, chain, signing_mode, device_wallet, device_id, owner_address, onchain_registered, walletExplorerUrl, is_active, is_online, last_seen_at, last_nonce, daily_limit_enabled, max_daily_tx, wallet_access: "OPEN"|"LINKED_ONLY", daily_spend_limit, created_at, deviceSecret?}`

| Method & path | Notes |
| :--- | :--- |
| `POST /v1/servers/:slug/devices` | `{name, slug?, chipType?, signingMode?: "CUSTODIAL_HMAC" \| "EDGE_ECDSA", deviceWallet?}` (`deviceWallet` required for `EDGE_ECDSA`). → `201 {device, deviceSecret}`. Costs 0 gas: the device is registered on-chain lazily with its first event. |
| `GET /v1/devices` | `{devices:[Device + {server_slug, server_name}]}`: every device of the account, or of the API key's server. No secrets. |
| `DELETE /v1/servers/:slug/devices/:id` | Owner only. Removes the device, its wallet and its history from the platform (on-chain history is permanent). Answers `409` while the wallet still holds ETH or a known token. |
| `GET /v1/devices/:id` | `{device, balances:{chain, chainId, ethWei, ethFormatted, onChainNonce, isRegisteredOnChain, isActiveOnChain}, deviceSecret?, serverKey?, events:[Event], commands:[Command]}` |
| `POST /v1/devices/:id/kill` | `{isActive?: boolean}` (toggles if omitted) → `{ok, isActive}`. Turning a paused board back on is for the owner only. What was waiting to be sent when it was paused fails. |
| `POST /v1/devices/:id/policy` | `{dailyLimitEnabled?, maxDailyTx?, walletAccess?: "OPEN" \| "LINKED_ONLY", dailySpendLimit?: "0.05" \| null}` → `{ok, dailyLimitEnabled, maxDailyTx, walletAccess, dailySpendLimit}`. The last two are for the owner only, as well as raising or turning off the daily limit. |
| `POST /v1/devices/:id/rotate-secret` | Owner only. → `{deviceSecret}`. Closes the live connections of the board. |
| `POST /v1/devices/:id/commands` | `{action, params?: object, ttlSeconds?: 10..3600 (default 60)}` → `201 {command:{id, action, params, status:"PENDING", expiresAt, deliveredSockets}}` |
| `POST /v1/devices/:id/test-event` | Owner only, custodial devices on testnets only. No body. Queues a `DEVICE_RECORD` with subject `test-event` and `data: {"test": true, "source": "dashboard"}`, exactly as if the device had sent it (same limits, Kill Switch and transaction) → `202` with the response of `POST /v1/hw/events`. It does not mark the device as online. |
| `POST /v1/devices/:id/withdraw` | Owner only, custodial devices only. `{destination, amountWei?}` → `{txHash, amountWei, ethFormatted, explorerUrl}`. Moves ETH out of the device wallet, also while it is paused. Without `amountWei` it takes everything out; an unknown field is rejected. |

### Wallet of a device, seen by its owner
| Method & path | Notes |
| :--- | :--- |
| `GET /v1/devices/:id/wallet` | `{address, chain, chain_id, symbol, balance, balance_wei, access, daily_spend_limit, spent_today, explorer_url, tokens:[{token, symbol, decimals, balance, balance_raw}]}`. `tokens` are the ones the gateway knows on that network. |
| `POST /v1/devices/:id/wallet/send` | Owner only. `{to, amount, token?}` |
| `POST /v1/devices/:id/wallet/send-nft` | Owner only. `{contract, token_id, to, quantity?}` |
| `POST /v1/devices/:id/wallet/call` | Owner only. `{contract, function, args?, value?}` |

The last three take the same fields and give the same answers as the ones the device uses
([02 §3.6](./02-hardware-protocol.md)), but the limits of the device do not apply to its owner. They
appear in the activity with `by_owner: true`.

### Machine of a device
What a board does, as data: its parts and its rules. The wires, the program and the 3D scene are made from it.

| Method & path | Notes |
| :--- | :--- |
| `POST /v1/machines/view` | `{title, board: "ESP32" \| "ESP8266" \| "ARDUINO" \| "RASPBERRY_PI", parts: [{id, kind, label, drives?}], rules: [{when, then: [...]}]}` → `{machine, parts, rules, program, missing}`, the `view`. Saves nothing. `missing` lists the addresses that are still empty. |
| `GET /v1/devices/:id/machine` | `{view, earlier: [{id, since, machine, rules}]}`. `view` is `null` if it has none. `earlier` are the machines it had before, up to 20: to go back to one, save it again. |
| `POST /v1/devices/:id/machine` | Owner only. Saves it. Answers `400` and explains what is wrong when it could not work. |

### Assistant
| Method & path | Notes |
| :--- | :--- |
| `GET /v1/assistant` | Owner only. `{available, messages: [{id, role, content, proposal, outcome}]}` |
| `POST /v1/assistant` | Owner only. `{message, board?: id of the board they are looking at}` → `{messages: [question, answer]}`. `proposal` is what it prepared (`machine`, `limits`, `pause`, `order` or `contract`): it does nothing by itself, and whoever accepts it calls the endpoint of that action. `429` after `ASSISTANT_MESSAGES_PER_DAY`, `503` when the model cannot answer or after `ASSISTANT_MESSAGES_PER_DAY_IN_ALL`. |
| `POST /v1/assistant/:id/outcome` | `{outcome: "done" \| "dismissed"}`: only to remember it |
| `DELETE /v1/assistant` | Forgets the conversation |

### Events
`Event` = `{id, event_id, route, server_slug, device_slug, device_wallet, device_id, chain, action: "RECORD_DATA"|"CALL_CONTRACT", kind: "PAYMENT"|"NFT_TRANSFER"|"CONTRACT_CALL"|"DEVICE_RECORD"|"CASH_SALE", subject, value, unit, contract_target, function_name, args, by_owner, data, status: "QUEUED"|"SUBMITTED"|"TX_CONFIRMED"|"OFFCHAIN_SIGNED"|"FAILED", tx_hash, explorer_url, error_message, created_at, confirmed_at}`

| Method & path | Notes |
| :--- | :--- |
| `GET /v1/servers/:slug/events?device=<sp slug>&status=&limit=1..200&before=<ISO date>` | `{server, chain, events:[Event]}` newest first. |
| `GET /v1/events?server=&route=&status=&limit=&before=` | Same, across the account (or the API key's server). |

### Commands
`Command` = `{id, action, params, status: "PENDING"|"ACK_OK"|"FAILED"|"EXPIRED", ack_data, expires_at, created_at}`

### Approved contracts (for devices with `LINKED_ONLY` access)
| Method & path | Notes |
| :--- | :--- |
| `GET /v1/servers/:slug/contracts` | `{contracts:[{id, name, chain, contract_address, abi_json, allowed_functions, is_active, created_at}]}` |
| `POST /v1/servers/:slug/contracts` | Owner only. `{name, contractAddress, abi: [...], allowedFunctions?: string[]}`, or `{name, contractAddress, functions: ["buy(uint256)"]}` without an ABI (empty list = every non-view function in the ABI). A function is approved with the parameters it has in that `abi`: another one with the same name is refused, unless the `abi` includes it too. Upserts by address. |
| `DELETE /v1/servers/:slug/contracts/:id` | Owner only. |

### API keys & webhooks
| Method & path | Notes |
| :--- | :--- |
| `GET/POST /v1/servers/:slug/api-keys`, `DELETE …/:id` | Owner only for create/revoke. `POST {name}` → `201 {apiKey, record}`; the key is shown once. |
| `GET /v1/servers/:slug/webhooks` | `{webhooks:[{id, url, is_active, created_at}], logs:[{id, webhook_id, route, event_type, status_code, ok, attempt, created_at}]}` |
| `POST /v1/servers/:slug/webhooks` | `{url}` (HTTPS required in production; private/loopback addresses are rejected) → `201 {webhook:{id, url, secret, …}}`; the secret is shown once. |
| `DELETE /v1/servers/:slug/webhooks/:id` | |

### Platform
| Method & path | Notes |
| :--- | :--- |
| `GET /health` | `{ok, service, version, db, defaultChain, enabledChains, liveEnabled, chains:{"arbitrum-sepolia": ChainStatus, "arbitrum-one": ChainStatus}}`. `enabledChains` lists the networks where projects can be created; the dashboard shows the others as "Soon". |
| `GET /v1/overview` | Dashboard KPIs: `{user, defaultChain, chainStatus, counts:{servers, devices, devicesOnline, events, eventsConfirmed, eventsSigned, eventsQueued, eventsFailed, events24h, contracts, apiKeys}, recentEvents:[Event]}`. `eventsConfirmed` counts `TX_CONFIRMED` only; `eventsSigned` counts `OFFCHAIN_SIGNED`. |
| `GET /v1/ticker` | Public, anonymized network activity: `{chain, chainName, registryAddress, devicesOnline, devicesTotal, recent:[{chain, action, kind, value, unit, status, txShort}]}` (no routes or usernames). |
| `GET /v1/sdk/{arduino,raspberry-python,linux-node}.zip` | SDK downloads. |

`ChainStatus` = `{chain, name, chainId, isTestnet, explorerBaseUrl, registryAddress, registryExplorerUrl, accountImplAddress, liveEnabled, relayerAddress, ownerAddress}`

---

## 3. Webhooks

Each server can register HTTPS endpoints. The gateway POSTs:

```
Content-Type: application/json
X-Electrorex-Event: event.confirmed
X-Electrorex-Delivery: 6f1c…               (unique per delivery, stable across retries)
X-Electrorex-Timestamp: 1767225600
X-Electrorex-Signature: sha256=<hex HMAC-SHA256(webhookSecret, "<timestamp>.<raw body>")>

{"id":"6f1c…","event":"event.confirmed","server":"vending-north","route":"alice/vending-north/sp1",
 "timestamp":"2026-01-01T00:00:00.000Z","data":{…Event…}}
```

Event types: `event.confirmed`, `event.failed`, `event.signed` (off-chain mode),
`command.ack`.

Receivers MUST verify the signature over the **raw** body with a constant-time
comparison and SHOULD reject timestamps older than 5 minutes. Any 2xx response is
a success; otherwise the delivery is retried up to 3 times (after ~1 s, 5 s, 25 s).
`packages/sdk-ts` (`verifyWebhookSignature`) and `packages/sdk-python`
(`verify_webhook_signature`) implement verification.

---

## 4. SDKs

| Package | Audience | Contents |
| :--- | :--- | :--- |
| `packages/sdk-arduino` | Firmware (Arduino IDE / PlatformIO) | `ElectrorexDevice` for ESP8266/ESP32 with `board.wallet` (HTTPS + WSS, signed requests, command handling), `ElectrorexSerial` for any Arduino behind a Wi-Fi module or a USB bridge, `ElectrorexEdgeSigner` (ESP32, Level 2). |
| `packages/sdk-python` | Raspberry Pi / Linux | `ElectrorexDevice` with `device.wallet` (stdlib only), optional edge signing with `eth-account`, USB-serial bridge, webhook verification. |
| `packages/sdk-ts` | Node.js / browsers | `ElectrorexClient` (REST API for dashboards and back-ends), `ElectrorexDevice` (hardware protocol) with `DeviceWallet`, `signEdgeEvent`, `verifyWebhookSignature`. |
| `packages/bridge-node` | Linux gateways | USB-serial ⇄ WebSocket bridge multiplexing many SPs over one Server Key. |
