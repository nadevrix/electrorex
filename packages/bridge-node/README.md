# @electrorex/bridge-node

This bridge runs on a Linux box or Raspberry Pi. It connects boards without network (Arduino Uno/Nano/Mega, STM32, …) to the [Electrorex](../../README.md) gateway over **one WebSocket and one Server Key**. Every board still has its own wallet on Arbitrum.

It implements [docs/02-hardware-protocol.md](../../docs/02-hardware-protocol.md) §4 (WebSocket, server mode) and §7 (serial line protocol).

```
 Arduino (sp1) ──USB──┐
 Arduino (sp2) ──USB──┼── bridge-node ══ wss://gateway/v1/connect ══ Electrorex ── Arbitrum
 Arduino (sp3) ──USB──┘     (Server Key)
```

## Usage

```bash
pnpm --filter @electrorex/bridge-node start -- \
  --gateway wss://your-gateway.example.com/v1/connect \
  --server alice/vending-north \
  --key srv_live_... \
  --port /dev/ttyUSB0=alice/vending-north/sp1 \
  --port /dev/ttyACM0=alice/vending-north/sp2 \
  --baud 115200
```

You can also build the package and run the `electrorex-bridge` binary (`pnpm --filter @electrorex/bridge-node build`).

| Option | Env fallback | Default |
| :--- | :--- | :--- |
| `--gateway <ws url>` | `ELECTROREX_GATEWAY_WS` | `ws://localhost:4000/v1/connect` |
| `--server <user>/<server>` | `ELECTROREX_SERVER` | inferred from the first `--port` |
| `--key <srv_live_…>` | `ELECTROREX_SERVER_KEY` | required |
| `--port <path>=<route>` (repeatable) | | at least one, unless `--simulate` |
| `--baud <n>` | | `115200` |
| `--queue-size <n>` | | `1000` frames |
| `--simulate`, `--simulate-sp <sp>` | | off, `sp1` |
| `--verbose` | | off (also prints the boards' debug output) |

### Try it without hardware

```bash
pnpm --filter @electrorex/bridge-node start -- --server alice/vending-north --key srv_live_... --simulate
alice/vending-north/sp1> balance
alice/vending-north/sp1> send 0.01 0x…
alice/vending-north/sp1> sale 5.00 USD slot-1
alice/vending-north/sp1> record 21.5 C temperature
alice/vending-north/sp1> ack cmd_9f2c OK
```

## What the bridge does

- **Authentication.** It sends `AUTH_HELLO` with `mode: "server"`, then answers the challenge with `HMAC-SHA256(serverKey, challenge + "." + serverRoute)`. The key never travels.
- **Board → gateway.** It forwards `WALLET`, `ASK`, `SIGN_EVENT`, `CALL_CONTRACT` and `ACK` lines and adds the `route` of the port. A board can target another SP of the same server with `"sp":"sp2"`, but it can never choose a route outside its server. When `event_id` is missing, the bridge assigns one on arrival, so retries stay idempotent.
- **Gateway → board.** `CMD`, `TX_RESULT` and `ANSWER` frames are written to the port that owns their `route`, without the fields a small board does not use.
- **Dropped lines.** Lines that are not JSON (treated as debug output), lines over 512 bytes, unknown frame types and every `AUTH_*` frame from a board are dropped.
- **Resilience.**
  - Serial ports are opened once and reopened only if a board is unplugged.
  - The WebSocket reconnects on its own, with exponential backoff (1 s up to 30 s) and jitter.
  - It sends a `PING` every 25 s.
  - Wallet actions are never queued: while offline they are refused at once, so a payment cannot leave hours later. Questions (`ASK`) are answered at once with an error that says there is no connection.
  - Other frames produced while offline go into a bounded FIFO queue (the oldest frame is dropped, with a log line, when full).
  - Events stay "in flight" until the gateway answers with `TX_RESULT`, and are re-sent after a reconnect. The gateway deduplicates on `(route, event_id)`, so nothing is recorded twice.

All buffering is in memory. Run the bridge under systemd (`Restart=always`) for unattended deployments.

## Serial line format

One JSON object per line, `\n`-terminated, at most 512 bytes:

```json
{"t":"WALLET","action":"send","event_id":"pay_0001","to":"0x…","amount":"0.01"}
{"t":"ASK","id":"1","ask":"balance"}
{"t":"SIGN_EVENT","event_id":"evt_0001","kind":"CASH_SALE","subject":"slot-1","value":"5.00","unit":"USD","data":{"pulses":5}}
{"t":"CALL_CONTRACT","event_id":"int_0001","contract_target":"0x…","function_name":"dispense","args":[1]}
{"t":"ACK","id":"cmd_9f2c","status":"OK","data":{}}
```

The `ElectrorexSerial` class of `packages/sdk-arduino` produces these lines for you.

## Development

```bash
pnpm --filter @electrorex/bridge-node typecheck
pnpm --filter @electrorex/bridge-node build
```
