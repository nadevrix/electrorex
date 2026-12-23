# Electrorex Python SDK

The [Electrorex](../../README.md) SDK for boards that run Python, such as a Raspberry Pi. Every board has its own wallet on Arbitrum: it says what it wants to do, and the gateway signs, sends and pays the gas.

- `electrorex.py` uses only the standard library (Python ≥ 3.9). It provides the wallet, signed hardware requests, events, contract intents, remote commands and webhook verification.
- Level 2 edge signing (`EDGE_ECDSA`, EIP-712 on the device) is optional and needs `eth-account`.
- `raspberry_bridge_usb.py` connects Arduino-class boards over USB-serial to the gateway.

The spec is [docs/02-hardware-protocol.md](../../docs/02-hardware-protocol.md). The SDK reproduces the canonical vectors in [docs/protocol-test-vectors.json](../../docs/protocol-test-vectors.json).

```bash
pip install pyserial          # only for the USB bridge
pip install "eth-account>=0.10"  # only for EDGE_ECDSA devices / compute_device_id()
```

Copy `electrorex.py` next to your script, or add this folder to `PYTHONPATH`.

## The wallet

```python
from electrorex import ElectrorexDevice, ElectrorexError

board = ElectrorexDevice("http://localhost:4000", "alice/kiosks/entrance", "sec_live_...")
wallet = board.wallet

print(wallet.address, wallet.balance(), "ETH", wallet.balance("USDC"), "USDC")

payment = wallet.send(shop, "0.01")                 # ETH
wallet.send(shop, "1.50", "USDC")                   # a token, by symbol or address
wallet.send_nft(collection, 42, winner)

price = wallet.read(store, "priceOf(uint256) returns (uint256)", [7])   # free
try:
    order = wallet.call(store, "buy(uint256)", [7], value="0.002")      # pays 0.002 ETH
    wallet.wait(order)                              # until it is confirmed on Arbitrum
except ElectrorexError as err:
    print(err.message)                              # "The action would fail: sold out."

signature = wallet.sign("door opened")

if wallet.wait_for_payment("0.002"):                # True when that much arrives
    open_the_door()
```

- Amounts are text in whole units (`"0.01"`), never floats. Large integers come back from `read` as text.
- A mistake raises `ElectrorexError` at once with the reason. `wait` raises it too when the action fails later.
- Pass `event_id` to retry safely: the same id never pays twice.
- The wallet needs a balance to buy. The network fees are paid by the gateway.

## Device client

```python
from electrorex import ElectrorexDevice, ElectrorexError

device = ElectrorexDevice(
    base_url="http://localhost:4000",
    route="alice/vending-north/sp1",
    secret="sec_live_...",          # Device Secret, or the server's srv_live_... key
)

device.time()                       # optional: sync the clock on boards without RTC
res = device.record_event(subject="slot-1", value="5.00", unit="USD",
                          data={"pulses": 5}, kind="CASH_SALE")
print(res["status"], res["event_id"])   # QUEUED evt_...

# Call a contract linked to the server (the gateway encodes it with the stored ABI)
device.call_contract("0xContract...", function_name="dispense", args=[1])

# Remote commands
cmd = device.poll_command()
if cmd:
    if device.is_command_expired(cmd):
        device.ack(cmd["id"], "EXPIRED")
    else:
        ...  # actuate
        device.ack(cmd["id"], "OK", {"dispensed": True})
```

- Every request is signed with HMAC-SHA256 (`X-Electrorex-Timestamp` and `X-Electrorex-Signature`), so the secret never travels.
- `event_id` is generated when omitted. **Reuse it when you retry** the same physical event, because `(route, event_id)` is idempotent.
- `value` is a decimal string (`"5.00"`, `"-3.25"`). It is validated against `^-?\d{1,60}(\.\d{1,18})?$` before sending.
- When the gateway answers `401` because the local clock is off, the client adopts the gateway's `X-Electrorex-Time` and retries once.
- All failures raise `ElectrorexError` with `.status` (`0` = network error), `.message` and `.body`. `err.is_transient` tells you whether to retry later.

### Level 2: edge signatures

Create the SP as `EDGE_ECDSA` with the device's address, then pass the key:

```python
device = ElectrorexDevice(base_url, route, secret, edge_private_key=open("/etc/electrorex/key").read().strip())
device.record_event(subject="temperature", value="21.50", unit="C")
device.call_contract("0xContract...", call_data="0x...")   # edge intents sign exact calldata
```

The client reads `/v1/hw/identity` and refuses to sign with a key that does not match the registered wallet.

- **Records** sign `RecordEvent` (registry domain) with `nonce = max(local, last_nonce) + 1` and `deadline = now + 1 h`.
- **Intents** sign `Execute` for `ElectrorexDeviceAccount`. The device wallet is delegated to it with EIP-7702, so target contracts see `msg.sender = device wallet`.
  - The domain's `verifyingContract` is the device wallet.
  - The nonce is the sequential account nonce, `max(local, account_nonce)`.
  - The first intent of a not-yet-delegated wallet also carries the EIP-7702 `authorization`.

### Helpers

| Function | Purpose |
| :--- | :--- |
| `sign_request(secret, route, method, path, body="", timestamp=None)` | Canonical HMAC signature and headers |
| `sign_ws_challenge(secret, challenge, route)` | WebSocket `AUTH_VERIFY` signature |
| `encode_value("-3.25") -> (-325, 2)` | `(int256 value, uint8 decimals)` |
| `compute_device_id(owner, route)` | On-chain device id (needs eth-account) |
| `sign_edge_event(key, *, chain_id, registry, device_id, kind, subject, value, unit, data_json, nonce, deadline)` | EIP-712 `RecordEvent` (needs eth-account) |
| `sign_edge_intent(key, *, chain_id, device_wallet, device_id, target, call_data, calls=None, data_json, nonce, deadline)` | EIP-712 `Execute` for `ElectrorexDeviceAccount` (needs eth-account) |
| `sign_edge_authorization(key, *, chain_id, account_impl, nonce=0)` | EIP-7702 authorization in the `/v1/hw/intents` wire format (needs eth-account) |
| `authorization_hash(chain_id, address, nonce=0)` | `keccak256(0x05 ‖ rlp([chain_id, address, nonce]))` |
| `verify_webhook_signature(raw_body, headers_or_signature, secret, timestamp=None, *, tolerance_sec=300)` | Constant-time webhook verification |

### Webhook receiver (Flask example)

```python
from flask import Flask, request, abort
from electrorex import verify_webhook_signature

app = Flask(__name__)

@app.post("/webhooks/electrorex")
def electrorex_webhook():
    if not verify_webhook_signature(request.get_data(), request.headers, WEBHOOK_SECRET):
        abort(401)
    delivery = request.get_json()
    print(delivery["event"], delivery["route"], delivery["data"]["status"])
    return "", 204
```

## USB-serial bridge

Boards without network print one JSON object per line (spec §7). The bridge owns the **Server Key**, maps each port to an SP route and talks to the gateway over signed HTTPS:

```bash
python3 raspberry_bridge_usb.py \
  --gateway https://your-gateway.example.com \
  --key srv_live_... \
  --port /dev/ttyACM0=alice/vending-north/sp1 \
  --port /dev/ttyUSB0=alice/vending-north/sp2 \
  --baud 115200
```

`ELECTROREX_GATEWAY` and `ELECTROREX_SERVER_KEY` can replace `--gateway` / `--key`. Other options: `--poll-interval` (default 2 s), `--queue-size` (default 1000) and `-v` to see the boards' debug prints.

| Direction | Behaviour |
| :--- | :--- |
| board → gateway | `WALLET`, `SIGN_EVENT`, `CALL_CONTRACT` and `ACK` lines are forwarded. A missing `event_id` is assigned on arrival, so retries stay idempotent. `"sp":"sp2"` targets another SP of the same server. |
| gateway → board | `CMD` lines (polled per route every 2 s; each command is written once, or again if the board stays silent for 15 s). Commands that are already expired are acknowledged as `EXPIRED`. `TX_RESULT` lines are written after each submission: `QUEUED` on success, `FAILED` with `error` on rejection. |
| dropped | Non-JSON lines (treated as debug output), lines over 512 bytes, `AUTH_*` frames, unknown types and any `route` field set by the board. |

Resilience:

- **Unplugged boards**: each port reconnects forever with backoff.
- **Gateway outages**: frames wait in a bounded, ordered in-memory queue. Network errors, timeouts, `401` (a wrong or rotated Server Key), `429` and `5xx` are retried with backoff up to 60 s. Other `4xx` answers are final. Wallet actions are the exception: they are given up after 60 s, so a payment never leaves hours later. The queue is in memory, so frames still queued when the bridge stops are lost.
- Final on-chain status (`TX_CONFIRMED` / `FAILED`) is not pushed over HTTP. Use webhooks, or `packages/bridge-node` (WebSocket), if boards need it.

Run it as a systemd service with `Restart=always` for unattended deployments.

## Tests

```bash
cd packages/sdk-python
python3 -m unittest discover -s tests       # or: pytest tests
```

The tests check the protocol vectors, run against an in-process fake gateway (signature checks, clock skew, errors, commands), and cover the bridge's line filtering, bounded queue and in-order store-and-forward. The edge-signing tests are skipped when `eth-account` is not installed.
