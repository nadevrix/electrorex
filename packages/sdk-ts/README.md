# @electrorex/sdk

The [Electrorex](../../README.md) SDK for boards that run Node.js. The board has its own wallet on Arbitrum and controls it from its own code. The gateway signs for it and pays the gas. The same SDK exists for [Arduino, ESP32 and ESP8266](../sdk-arduino) and for [Python](../sdk-python).

- **`ElectrorexDevice`**: the board. `device.wallet` pays, charges, buys, reads and signs. It uses signed HTTP requests, can sign events on the device with EIP-712 (Level 2, `EDGE_ECDSA`), and handles commands and clock skew.
- **`ElectrorexClient`**, optional: the platform API for your own server, to create many boards at once, send them orders or receive notifications. A board does not need it, and neither does a website that sells to boards: that one only needs its contract.
- **Pure helpers**: request signing, value encoding, device ids, EIP-712 typed data and webhook verification. They match the canonical vectors in [`docs/protocol-test-vectors.json`](../../docs/protocol-test-vectors.json).

The specs are [docs/02-hardware-protocol.md](../../docs/02-hardware-protocol.md) and [docs/04-platform-api.md](../../docs/04-platform-api.md).

Requirements: Node.js ≥ 18.17 or a modern browser. The only runtime dependency is [`viem`](https://viem.sh). Nothing imports `node:*`, so the package also bundles for the browser.

```bash
pnpm add @electrorex/sdk        # inside this monorepo: pnpm --filter @electrorex/sdk build
```

## The wallet of a board (`device.wallet`)

```ts
import { ElectrorexDevice } from "@electrorex/sdk";

const { wallet } = new ElectrorexDevice({ baseUrl, route: "alice/kiosks/entrance", secret: "sec_live_…" });

await wallet.balance();            // "0.093"
await wallet.balance("USDC");      // "5"
await wallet.send({ to: shop, amount: "0.01" });
await wallet.send({ to: shop, amount: "1.50", token: "USDC" });
await wallet.sendNft({ contract: collection, tokenId: 42, to: winner });
await wallet.read({ contract: store, function: "priceOf(uint256) returns (uint256)", args: [7] });
const order = await wallet.call({ contract: store, function: "buy(uint256)", args: [7], value: "0.002" });
await wallet.waitFor(order);       // until it is confirmed on Arbitrum
await wallet.sign("door opened");

if (await wallet.waitForPayment("0.002")) openTheDoor();   // true when that much arrives
```

Amounts are text in whole units. A mistake throws `ElectrorexApiError` with the reason in `message`. Pass `eventId` to retry safely: the same id never pays twice.

## Advanced: manage boards from your server (`ElectrorexClient`)

```ts
import { ElectrorexClient, ElectrorexApiError } from "@electrorex/sdk";

const client = new ElectrorexClient({ baseUrl: "http://localhost:4000", apiKey: process.env.ELECTROREX_API_KEY });

const { events } = await client.listServerEvents("vending-north", { device: "sp1", status: "TX_CONFIRMED", limit: 20 });

const { devices } = await client.getServer("vending-north");
const sp1 = devices.find((d) => d.slug === "sp1")!;
console.log(sp1.device_wallet, sp1.is_online);

await client.sendCommand(sp1.id, { action: "DISPENSE", params: { slot: 1 }, ttlSeconds: 60 });
await client.setKillSwitch(sp1.id, false); // stop a malfunctioning device

try {
  await client.getServer("does-not-exist");
} catch (err) {
  if (err instanceof ElectrorexApiError) console.error(err.status, err.message); // 404 "Server not found"
}
```

Owner sessions: `await client.login(username, password)` stores the session token on the client. You can also pass `{ token }` to the constructor.

| Area | Methods |
| :--- | :--- |
| Platform | `health()`, `overview()`, `ticker()` |
| Auth | `register(u, p)`, `login(u, p)`, `me()`, `setToken(t)` |
| Servers | `listServers()`, `createServer({ name, slug?, chain? })`, `getServer(slug)`, `rotateServerKey(slug)` |
| Devices | `createDevice(slug, { name, slug?, chipType?, signingMode?, deviceWallet? })`, `listDevices()`, `deleteDevice(slug, id)`, `getDevice(id)`, `setKillSwitch(id, isActive?)`, `updateDevicePolicy(id, { dailyLimitEnabled?, maxDailyTx?, walletAccess?, dailySpendLimit? })`, `rotateDeviceSecret(id)`, `sendCommand(id, { action, params?, ttlSeconds? })`, `withdraw(id, { destination, amountWei? })` |
| Wallets, as their owner | `getDeviceWallet(id)`, `sendFromDevice(id, { to, amount, token? })`, `sendNftFromDevice(id, { contract, tokenId, to })`, `callFromDevice(id, { contract, function, args?, value? })` |
| Events | `listServerEvents(slug, { device?, status?, limit?, before? })`, `listEvents({ server?, route?, status?, limit?, before? })` |
| Contracts | `listContracts(slug)`, `upsertContract(slug, { name, contractAddress, abi, allowedFunctions? })`, `deleteContract(slug, id)` |
| API keys | `listApiKeys(slug)`, `createApiKey(slug, name)`, `revokeApiKey(slug, id)` |
| Webhooks | `listWebhooks(slug)`, `createWebhook(slug, url)`, `deleteWebhook(slug, id)` |

## Hardware protocol (`ElectrorexDevice`)

```ts
import { ElectrorexDevice } from "@electrorex/sdk";

const device = new ElectrorexDevice({
  baseUrl: "http://localhost:4000",
  route: "alice/vending-north/sp1",
  secret: process.env.ELECTROREX_DEVICE_SECRET!, // sec_live_… or the Server Key srv_live_…
});

// Record a physical event. event_id is generated when omitted. Reuse it on retries,
// because (route, event_id) is idempotent and only one transaction is ever sent.
const res = await device.recordEvent({ kind: "CASH_SALE", subject: "slot-1", value: "5.00", unit: "USD", data: { pulses: 5 } });
console.log(res.status); // "QUEUED"; confirmation arrives later via webhooks / TX_RESULT

// Call a contract linked to the server (custodial: the gateway encodes it with the stored ABI)
await device.callContract({ contractTarget: "0x…", functionName: "dispense", args: [1] });

// Remote commands
const cmd = await device.pollCommand();
if (cmd) {
  if (device.isCommandExpired(cmd)) await device.ack(cmd.id, "EXPIRED");
  else {
    /* actuate */
    await device.ack(cmd.id, "OK", { dispensed: true });
  }
}
```

Every request is signed (`X-Electrorex-Timestamp` and `X-Electrorex-Signature`), so the secret never leaves the process. If the gateway answers `401` and its `X-Electrorex-Time` header shows the local clock is off, the device adopts the gateway clock and retries once. You can also call `await device.time()` at boot.

### Level 2: edge signatures (`EDGE_ECDSA`)

Create the SP with `signingMode: "EDGE_ECDSA"` and the device's **address**. The private key stays on the device:

```ts
const edge = new ElectrorexDevice({ baseUrl, route, secret, edgePrivateKey: process.env.DEVICE_KEY as `0x${string}` });
await edge.recordEvent({ subject: "temperature", value: "21.50", unit: "C" });

// Intents must sign the exact calldata: pass `callData`, or `abi` so it is encoded locally.
await edge.callContract({ contractTarget: "0x…", abi, functionName: "dispense", args: [1n] });
```

The device reads `GET /v1/hw/identity` once and caches it. It sends `data_json`, so the payload hash is byte-exact. It refuses to sign if the key does not match the registered `device_wallet`.

- **Records** sign `RecordEvent` for the registry (`ElectrorexRegistry` v2) with `nonce = max(local, last_nonce) + 1` and `deadline = now + 1 h`.
- **Intents** run through EIP-7702. The device wallet is delegated to `ElectrorexDeviceAccount`, so the target contract sees `msg.sender = device wallet` (the device can hold tokens, have roles, mint and pay with 0 ETH).
  - The device signs `Execute(bytes32 deviceId,Call[] calls,bytes32 payloadHash,uint256 nonce,uint256 deadline)` with the domain `{ name: "ElectrorexDeviceAccount", version: "1", chainId, verifyingContract: device_wallet }`.
  - It uses the sequential account nonce `max(local, account_nonce)`.
  - While `account_delegated` is false, the first intent also carries the EIP-7702 `authorization` for `account_impl` (EOA nonce 0), made with `signEdgeAuthorization`.

## Helpers

```ts
import {
  signHardwareRequest, signWsChallenge, encodeValue, computeDeviceId,
  buildRecordEventTypedData, buildExecuteTypedData, signEdgeEvent, signEdgeIntent, signEdgeAuthorization,
  verifyWebhookSignature,
} from "@electrorex/sdk";

encodeValue("-3.25");                    // { value: -325n, decimals: 2 }
computeDeviceId(owner, "alice/vending-north/sp1");
signHardwareRequest({ secret, route, method: "POST", path: "/v1/hw/events", body }).headers;
```

### Verifying webhooks

Verify against the **raw** body. Do not re-serialize parsed JSON.

```ts
import express from "express";
import { verifyWebhookSignature } from "@electrorex/sdk";

app.post("/webhooks/electrorex", express.raw({ type: "application/json" }), (req, res) => {
  if (!verifyWebhookSignature(req.body, req.headers, process.env.ELECTROREX_WEBHOOK_SECRET!)) {
    return res.status(401).end();
  }
  const delivery = JSON.parse(req.body.toString("utf8"));
  // delivery.event: "event.confirmed" | "event.failed" | "event.signed" | "command.ack"
  res.status(204).end();
});
```

`verifyWebhookSignature(rawBody, headersOrParts, secret, { toleranceSec = 300 })` accepts Fetch `Headers`, Node `IncomingHttpHeaders`, or `{ signature, timestamp }`. The comparison is constant-time. Timestamps outside the tolerance are rejected.

## Development

```bash
pnpm --filter @electrorex/sdk build   # tsc -> dist/
pnpm --filter @electrorex/sdk test    # build + node --test (protocol vectors, fake gateway)
```
