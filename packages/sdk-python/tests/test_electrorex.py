"""Tests for electrorex.py against docs/protocol-test-vectors.json and a local fake gateway.

Run from packages/sdk-python with ``python -m unittest discover -s tests`` (or ``pytest``).
Edge-signing tests are skipped when the optional eth-account package is missing.
"""

import json
import os
import sys
import threading
import time
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))

import electrorex  # noqa: E402
from electrorex import (  # noqa: E402
    ElectrorexDevice,
    ElectrorexError,
    encode_value,
    sign_request,
    sign_ws_challenge,
    verify_webhook_signature,
)

VECTORS = json.loads((HERE.parent.parent.parent / "docs" / "protocol-test-vectors.json").read_text())

try:
    import eth_account  # noqa: F401

    HAS_ETH = True
except ImportError:
    HAS_ETH = False


class ProtocolVectorTests(unittest.TestCase):
    def test_signed_request_vector(self):
        v = VECTORS["http_signed_request"]
        signed = sign_request(v["secret"], v["route"], v["method"].lower(), v["path"], v["body"], v["timestamp"])
        self.assertEqual(signed["canonical"], v["canonical"])
        self.assertEqual(signed["signature"], v["signature_hex"])
        self.assertEqual(signed["headers"]["X-Electrorex-Signature"], v["signature_hex"])
        self.assertEqual(signed["headers"]["X-Electrorex-Timestamp"], str(v["timestamp"]))
        # Query strings are not part of the signed path; bytes bodies are accepted.
        again = sign_request(v["secret"], v["route"], "POST", v["path"] + "?a=1", v["body"].encode(), v["timestamp"])
        self.assertEqual(again["signature"], v["signature_hex"])

    def test_ws_auth_vector(self):
        v = VECTORS["ws_auth"]
        self.assertEqual(sign_ws_challenge(v["secret"], v["challenge"], v["route"]), v["sig_hex"])

    def test_encode_value(self):
        self.assertEqual(encode_value("-3.25"), (-325, 2))
        self.assertEqual(encode_value("−3.25"), (-325, 2))
        self.assertEqual(encode_value("12"), (12, 0))
        self.assertEqual(encode_value(12), (12, 0))
        self.assertEqual(encode_value("5.00"), (500, 2))
        self.assertEqual(encode_value("0.000000000000000001"), (1, 18))
        for bad in ["", "1.", ".5", "+1", "1e3", "1.0000000000000000001", "abc", "1,5", "1" * 61, True, 1e-7]:
            with self.assertRaises(ValueError, msg=repr(bad)):
                encode_value(bad)

    def test_webhook_verification(self):
        secret, ts = "whsec_test", 1767225600
        body = b'{"id":"6f1c","event":"event.confirmed","data":{"value":"5.00"}}'
        import hashlib
        import hmac

        sig = "sha256=" + hmac.new(secret.encode(), f"{ts}.".encode() + body, hashlib.sha256).hexdigest()
        headers = {"x-electrorex-signature": sig, "X-Electrorex-Timestamp": str(ts)}
        self.assertTrue(verify_webhook_signature(body, headers, secret, now=ts + 5))
        self.assertTrue(verify_webhook_signature(body.decode(), sig, secret, ts, now=ts))
        self.assertTrue(verify_webhook_signature(body, sig[7:], secret, str(ts), now=ts))
        self.assertFalse(verify_webhook_signature(body + b" ", headers, secret, now=ts))
        self.assertFalse(verify_webhook_signature(body, headers, "other", now=ts))
        self.assertFalse(verify_webhook_signature(body, sig, secret, ts + 1, now=ts))
        self.assertFalse(verify_webhook_signature(body, headers, secret, now=ts + 301))
        self.assertTrue(verify_webhook_signature(body, headers, secret, now=ts + 3000, tolerance_sec=3600))
        self.assertFalse(verify_webhook_signature(body, {}, secret, now=ts))


@unittest.skipUnless(HAS_ETH, "eth-account not installed")
class EdgeVectorTests(unittest.TestCase):
    def test_device_id(self):
        v = VECTORS["edge_record_event"]
        self.assertEqual(electrorex.compute_device_id(v["owner"], v["route"]), v["device_id"])

    def test_sign_edge_event_vector(self):
        v = VECTORS["edge_record_event"]
        i = v["input"]
        signed = electrorex.sign_edge_event(
            v["private_key"],
            chain_id=v["domain"]["chainId"],
            registry=v["domain"]["verifyingContract"],
            device_id=v["device_id"],
            kind=i["kind"],
            subject=i["subject"],
            value=i["value"],
            unit=i["unit"],
            data_json=i["data_json"],
            nonce=i["nonce"],
            deadline=i["deadline"],
        )
        self.assertEqual(signed["digest"], v["eip712_digest"])
        self.assertEqual(signed["signer"], v["device_wallet"])
        self.assertEqual(signed["signature"], v["signature"])
        from eth_account import Account

        recovered = Account._recover_hash(bytes.fromhex(signed["digest"][2:]), signature=bytes.fromhex(signed["signature"][2:]))
        self.assertEqual(recovered, v["device_wallet"])


# Same fixture and pinned digest as packages/sdk-ts/test/protocol.test.mjs.
EXECUTE_FIXTURE = {
    "target": "0x3333333333333333333333333333333333333333",
    # mint(0x4444…4444, 1000)
    "call_data": "0x40c10f19000000000000000000000000444444444444444444444444444444444444444400000000000000000000000000000000000000000000000000000000000003e8",
    "nonce": 0,
    "deadline": 1767229200,
}
EXECUTE_DIGEST = "0x0dd25c1101986cbbc5a9b1918ca6bc50df2948f311cd1a294aadb7fdf0e4f299"


@unittest.skipUnless(HAS_ETH, "eth-account not installed")
class ExecuteAndAuthorizationTests(unittest.TestCase):
    def test_execute_digest_matches_typescript(self):
        from eth_account import Account

        v = VECTORS["edge_record_event"]
        f = EXECUTE_FIXTURE
        signed = electrorex.sign_edge_intent(
            v["private_key"], chain_id=421614, device_wallet=v["device_wallet"], device_id=v["device_id"],
            target=f["target"], call_data=f["call_data"], data_json=v["input"]["data_json"],
            nonce=f["nonce"], deadline=f["deadline"],
        )
        self.assertEqual(signed["digest"], EXECUTE_DIGEST)
        recovered = Account._recover_hash(bytes.fromhex(signed["digest"][2:]), signature=bytes.fromhex(signed["signature"][2:]))
        self.assertEqual(recovered, v["device_wallet"])
        batch = electrorex.sign_edge_intent(
            v["private_key"], chain_id=421614, device_wallet=v["device_wallet"], device_id=v["device_id"],
            calls=[{"target": f["target"], "value": 0, "data": f["call_data"]}], data_json=v["input"]["data_json"],
            nonce=f["nonce"], deadline=f["deadline"],
        )
        self.assertEqual(batch["digest"], EXECUTE_DIGEST)

    def test_authorization_recovers_to_device_wallet(self):
        from eth_account import Account

        v = VECTORS["edge_record_event"]
        impl = "0x5555555555555555555555555555555555555555"
        auth = electrorex.sign_edge_authorization(v["private_key"], chain_id=421614, account_impl=impl)
        self.assertEqual(sorted(auth), ["address", "chain_id", "nonce", "r", "s", "y_parity"])
        self.assertEqual((auth["chain_id"], auth["address"], auth["nonce"]), (421614, impl, 0))
        self.assertIn(auth["y_parity"], (0, 1))
        digest = bytes.fromhex(electrorex.authorization_hash(421614, impl, 0)[2:])
        sig = bytes.fromhex(auth["r"][2:] + auth["s"][2:]) + bytes([auth["y_parity"] + 27])
        self.assertEqual(Account._recover_hash(digest, signature=sig), v["device_wallet"])
        # Identical to the TypeScript SDK (viem signAuthorization) for the same inputs.
        self.assertEqual(auth["r"], "0xe40f47aeeaf69c2e9f4823274138b9738c4ccb33a6afc335827b6e0d04b14715")
        self.assertEqual(auth["s"], "0x73509d8294dab18984b5018519793b3e602c0a3d2c3522d0e9c215b15f1306d5")
        self.assertEqual(auth["y_parity"], 1)
        # And with eth-account's own EIP-7702 implementation, when the installed version has it.
        if hasattr(Account, "sign_authorization"):
            ref = Account.sign_authorization({"chainId": 421614, "address": impl, "nonce": 0}, v["private_key"])
            self.assertEqual((ref.r, ref.s, ref.y_parity), (int(auth["r"], 16), int(auth["s"], 16), auth["y_parity"]))


# ---------------------------------------------------------------------------
# Fake gateway
# ---------------------------------------------------------------------------

SECRET = VECTORS["http_signed_request"]["secret"]
ROUTE = VECTORS["http_signed_request"]["route"]


class FakeGateway:
    def __init__(self, skew=0, identity=None):
        self.skew = skew
        self.identity = identity or {}
        self.calls = []
        self.replies = {}  # path -> (status, body), or a list of them to answer one by one
        self.pending_cmd = {"t": "CMD", "id": "cmd_1", "action": "DISPENSE", "params": {"slot": 1}}
        gateway = self

        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *args):
                pass

            def _reply(self, status, body):
                raw = json.dumps(body).encode()
                self.send_response(status)
                self.send_header("Content-Type", "application/json")
                self.send_header("X-Electrorex-Time", str(gateway.now()))
                self.send_header("Content-Length", str(len(raw)))
                self.end_headers()
                self.wfile.write(raw)

            def _handle(self, method):
                path = self.path.split("?")[0]
                length = int(self.headers.get("Content-Length") or 0)
                body = self.rfile.read(length).decode() if length else ""
                gateway.calls.append({"method": method, "path": path, "headers": dict(self.headers), "body": json.loads(body) if body else None})
                if path == "/v1/hw/time":
                    return self._reply(200, {"now": gateway.now()})
                ts = int(self.headers.get("X-Electrorex-Timestamp") or 0)
                expected = sign_request(SECRET, self.headers.get("X-Electrorex-Route", ""), method, path, body, ts)["signature"]
                if abs(ts - gateway.now()) > 300:
                    return self._reply(401, {"error": "Timestamp outside the allowed window"})
                if expected != self.headers.get("X-Electrorex-Signature"):
                    return self._reply(401, {"error": "Bad signature"})
                if path == "/v1/hw/identity":
                    v = VECTORS["edge_record_event"]
                    ident = {
                        "route": ROUTE, "device_id": v["device_id"], "device_wallet": v["device_wallet"],
                        "owner": v["owner"], "signing_mode": "CUSTODIAL_HMAC", "chain": "arbitrum-sepolia",
                        "chain_id": 421614, "registry": v["domain"]["verifyingContract"], "last_nonce": 41,
                        "account_impl": "0x5555555555555555555555555555555555555555",
                        "account_delegated": False, "account_nonce": 0,
                        "server_time": gateway.now(),
                    }
                    ident.update(gateway.identity)
                    return self._reply(200, ident)
                if path in gateway.replies:
                    reply = gateway.replies[path]
                    return self._reply(*(reply.pop(0) if isinstance(reply, list) else reply))
                if path in ("/v1/hw/events", "/v1/hw/intents", "/v1/hw/wallet/send", "/v1/hw/wallet/send-nft", "/v1/hw/wallet/call"):
                    parsed = json.loads(body)
                    if parsed.get("value") == "666":
                        return self._reply(422, {"error": "Daily limit reached"})
                    return self._reply(202, {"status": "QUEUED", "event_id": parsed["event_id"], "route": ROUTE,
                                             "tx_hash": None, "explorer_url": None, "cached": False})
                if path == "/v1/hw/commands/poll":
                    cmd = gateway.pending_cmd
                    if cmd is None:
                        return self._reply(200, {"t": "NOOP"})
                    return self._reply(200, dict(cmd, expires_at=gateway.now() + 60))
                if path == "/v1/hw/ack":
                    gateway.pending_cmd = None
                    return self._reply(200, {"ok": True})
                return self._reply(404, {"error": "Not found"})

            def do_GET(self):
                self._handle("GET")

            def do_POST(self):
                self._handle("POST")

        self.server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.url = f"http://127.0.0.1:{self.server.server_address[1]}"
        threading.Thread(target=self.server.serve_forever, daemon=True).start()

    def now(self):
        return int(time.time()) + self.skew

    def close(self):
        self.server.shutdown()
        self.server.server_close()


class DeviceTests(unittest.TestCase):
    def setUp(self):
        self.gw = FakeGateway()

    def tearDown(self):
        self.gw.close()

    def test_record_event_signed_with_data_json(self):
        dev = ElectrorexDevice(self.gw.url, ROUTE, SECRET)
        res = dev.record_event(subject="slot-1", value="5.00", unit="USD", data={"pulses": 5}, kind="CASH_SALE")
        self.assertEqual(res["status"], "QUEUED")
        call = self.gw.calls[-1]
        self.assertRegex(call["body"]["event_id"], r"^evt_[0-9a-z]+_[0-9a-f]{12}$")
        self.assertEqual(call["body"]["data_json"], '{"pulses":5}')
        self.assertNotIn("X-Electrorex-Secret", call["headers"])

    def test_gateway_error_is_raised(self):
        dev = ElectrorexDevice(self.gw.url, ROUTE, SECRET)
        with self.assertRaises(ElectrorexError) as ctx:
            dev.record_event(value="666")
        self.assertEqual(ctx.exception.status, 422)
        self.assertEqual(ctx.exception.message, "Daily limit reached")
        self.assertFalse(ctx.exception.is_transient)

    def test_wrong_secret(self):
        dev = ElectrorexDevice(self.gw.url, ROUTE, "sec_live_wrong")
        with self.assertRaises(ElectrorexError) as ctx:
            dev.identity()
        self.assertEqual(ctx.exception.status, 401)
        self.assertEqual(len(self.gw.calls), 1)

    def test_network_error_is_transient(self):
        dev = ElectrorexDevice("http://127.0.0.1:9", ROUTE, SECRET, timeout=2)
        with self.assertRaises(ElectrorexError) as ctx:
            dev.poll_command()
        self.assertEqual(ctx.exception.status, 0)
        self.assertTrue(ctx.exception.is_transient)

    def test_commands_and_ack(self):
        dev = ElectrorexDevice(self.gw.url, ROUTE, SECRET)
        cmd = dev.poll_command()
        self.assertEqual(cmd["action"], "DISPENSE")
        self.assertFalse(dev.is_command_expired(cmd))
        self.assertTrue(dev.is_command_expired({"expires_at": dev.now() - 1}))
        dev.ack(cmd["id"], "OK", {"dispensed": True})
        self.assertEqual(self.gw.calls[-1]["body"], {"id": "cmd_1", "status": "OK", "data": {"dispensed": True}})
        self.assertIsNone(dev.poll_command())

    def test_time(self):
        dev = ElectrorexDevice(self.gw.url, ROUTE, SECRET)
        self.assertAlmostEqual(dev.time(), int(time.time()), delta=2)


SHOP = "0x000000000000000000000000000000000000bEEF"


class WalletTests(unittest.TestCase):
    def setUp(self):
        self.gw = FakeGateway()
        self.wallet = ElectrorexDevice(self.gw.url, ROUTE, SECRET).wallet

    def tearDown(self):
        self.gw.close()

    def test_actions_use_the_names_of_the_protocol(self):
        self.wallet.send(SHOP, "0.01")
        self.wallet.send(SHOP, "1.5", "USDC", event_id="pay_1")
        self.wallet.send_nft(SHOP, 2**80, SHOP)
        self.wallet.call(SHOP, "buy(uint256,uint8[],bool)", [2**80, (1, 2), True], value="0.002")
        self.assertEqual([c["path"].rsplit("/", 1)[1] for c in self.gw.calls], ["send", "send", "send-nft", "call"])
        bodies = [c["body"] for c in self.gw.calls]
        self.assertRegex(bodies[0]["event_id"], r"^act_")
        self.assertEqual(bodies[1], {"event_id": "pay_1", "to": SHOP, "amount": "1.5", "token": "USDC"})
        self.assertEqual(bodies[2]["token_id"], str(2**80))
        self.assertEqual(bodies[3]["args"], [str(2**80), [1, 2], True])
        self.assertEqual(bodies[3]["value"], "0.002")

    def test_amounts_are_never_floats(self):
        with self.assertRaisesRegex(ValueError, "as text"):
            self.wallet.send(SHOP, 0.01)
        with self.assertRaises(ValueError):
            self.wallet.send(SHOP, "1", event_id="not valid!")
        self.assertEqual(self.gw.calls, [])

    def test_reads(self):
        self.gw.replies = {
            "/v1/hw/wallet": (200, {"balance": "0.093"}),
            "/v1/hw/wallet/tokens/USDC": (200, {"balance": "5"}),
            "/v1/hw/wallet/read": (200, {"result": "2000000000000000"}),
            "/v1/hw/wallet/sign": (200, {"signature": "0x01"}),
        }
        self.assertEqual(self.wallet.address, VECTORS["edge_record_event"]["device_wallet"])
        self.assertEqual((self.wallet.balance(), self.wallet.balance("USDC")), ("0.093", "5"))
        self.assertEqual(self.wallet.read(SHOP, "priceOf(uint256) returns (uint256)", [7]), "2000000000000000")
        self.assertEqual(self.wallet.sign("door opened"), "0x01")

    def test_charging_remembers_what_the_wallet_held(self):
        self.gw.replies = {
            "/v1/hw/wallet/incoming": [
                (200, {"paid": False, "since": "100"}),
                (200, {"paid": True, "since": "110"}),
                (200, {"paid": False, "since": "110"}),
            ]
        }
        self.assertTrue(self.wallet.wait_for_payment("0.001", interval=0.01))
        self.assertFalse(self.wallet.wait_for_payment("0.001", timeout=0))
        self.assertEqual(
            [c["body"] for c in self.gw.calls],
            [{"amount": "0.001"}, {"amount": "0.001", "since": "100"}, {"amount": "0.001", "since": "110"}],
        )

    def test_refusals_and_waiting(self):
        self.gw.replies = {
            "/v1/hw/wallet/call": (400, {"error": "The action would fail: sold out."}),
            "/v1/hw/wallet/actions/ok": [(200, {"status": s}) for s in ("QUEUED", "SUBMITTED", "TX_CONFIRMED")],
            "/v1/hw/wallet/actions/bad": (200, {"status": "FAILED", "error": "sold out"}),
            "/v1/hw/wallet/actions/slow": (200, {"status": "QUEUED"}),
        }
        with self.assertRaisesRegex(ElectrorexError, "sold out"):
            self.wallet.call(SHOP, "buy(uint256)", [7])
        self.assertEqual(self.wallet.wait({"event_id": "ok"}, interval=0.01)["status"], "TX_CONFIRMED")
        with self.assertRaisesRegex(ElectrorexError, "sold out"):
            self.wallet.wait("bad")
        with self.assertRaisesRegex(ElectrorexError, "still QUEUED. It was not cancelled"):
            self.wallet.wait("slow", timeout=0.05, interval=0.01)


class ClockSkewTests(unittest.TestCase):
    def test_retry_once_with_gateway_clock(self):
        gw = FakeGateway(skew=3600)
        try:
            dev = ElectrorexDevice(gw.url, ROUTE, SECRET)
            res = dev.record_event(event_id="evt_skew")
            self.assertEqual(res["event_id"], "evt_skew")
            self.assertEqual(len(gw.calls), 2)
            self.assertAlmostEqual(dev.clock_offset_sec, 3600, delta=1)
        finally:
            gw.close()


@unittest.skipUnless(HAS_ETH, "eth-account not installed")
class EdgeDeviceTests(unittest.TestCase):
    def test_edge_nonce_and_signature(self):
        from eth_account import Account
        from eth_account.messages import encode_typed_data

        v = VECTORS["edge_record_event"]
        gw = FakeGateway(identity={"signing_mode": "EDGE_ECDSA"})
        try:
            dev = ElectrorexDevice(gw.url, ROUTE, SECRET, edge_private_key=v["private_key"])
            dev.record_event(subject="slot-1", value="-3.25", unit="BOB", kind="CASH_SALE",
                             data_json=v["input"]["data_json"], event_id="evt_a")
            dev.record_event(event_id="evt_b")
            events = [c["body"] for c in gw.calls if c["path"] == "/v1/hw/events"]
            self.assertEqual([e["nonce"] for e in events], [42, 43])
            first = events[0]
            expected = electrorex.sign_edge_event(
                v["private_key"], chain_id=421614, registry=v["domain"]["verifyingContract"],
                device_id=v["device_id"], kind="CASH_SALE", subject="slot-1", value="-3.25", unit="BOB",
                data_json=v["input"]["data_json"], nonce=42, deadline=first["deadline"],
            )
            self.assertEqual(first["signature"], expected["signature"])

            with self.assertRaises(ValueError):
                dev.call_contract("0x3333333333333333333333333333333333333333", function_name="dispense")
        finally:
            gw.close()

    def test_edge_intents_use_account_nonce_and_send_authorization_once(self):
        from eth_account import Account

        v = VECTORS["edge_record_event"]
        gw = FakeGateway(identity={"signing_mode": "EDGE_ECDSA", "account_nonce": 7})
        try:
            dev = ElectrorexDevice(gw.url, ROUTE, SECRET, edge_private_key=v["private_key"])
            target = EXECUTE_FIXTURE["target"]
            dev.call_contract(target, call_data=EXECUTE_FIXTURE["call_data"])
            dev.call_contract(target, call_data="0xa9059cbb")
            first, second = [c["body"] for c in gw.calls if c["path"] == "/v1/hw/intents"]
            self.assertEqual((first["nonce"], second["nonce"]), (7, 8))
            self.assertEqual(first["authorization"]["address"], "0x5555555555555555555555555555555555555555")
            self.assertNotIn("authorization", second)
            expected = electrorex.sign_edge_intent(
                v["private_key"], chain_id=421614, device_wallet=v["device_wallet"], device_id=v["device_id"],
                target=target, call_data=EXECUTE_FIXTURE["call_data"], data_json=first["data_json"],
                nonce=7, deadline=first["deadline"],
            )
            self.assertEqual(first["signature"], expected["signature"])
            recovered = Account._recover_hash(bytes.fromhex(expected["digest"][2:]),
                                              signature=bytes.fromhex(first["signature"][2:]))
            self.assertEqual(recovered, v["device_wallet"])
            # Records keep their own registry nonce sequence.
            dev.record_event(event_id="evt_after")
            self.assertEqual(gw.calls[-1]["body"]["nonce"], 42)
        finally:
            gw.close()

    def test_delegated_wallet_sends_no_authorization(self):
        v = VECTORS["edge_record_event"]
        gw = FakeGateway(identity={"signing_mode": "EDGE_ECDSA", "account_delegated": True})
        try:
            dev = ElectrorexDevice(gw.url, ROUTE, SECRET, edge_private_key=v["private_key"])
            dev.call_contract("0x3333333333333333333333333333333333333333", call_data="0xa9059cbb")
            self.assertNotIn("authorization", gw.calls[-1]["body"])
            self.assertEqual(gw.calls[-1]["body"]["nonce"], 0)
        finally:
            gw.close()

    def test_mismatched_key_is_refused(self):
        gw = FakeGateway(identity={"signing_mode": "EDGE_ECDSA"})
        try:
            dev = ElectrorexDevice(gw.url, ROUTE, SECRET, edge_private_key="0x" + "01" * 32)
            with self.assertRaises(ElectrorexError):
                dev.record_event()
        finally:
            gw.close()


if __name__ == "__main__":
    unittest.main()
