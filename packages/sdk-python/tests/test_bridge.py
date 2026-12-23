"""Tests for raspberry_bridge_usb.py line handling and store-and-forward (no serial hardware needed)."""

import json
import sys
import threading
import time
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
sys.path.insert(0, str(HERE))

import raspberry_bridge_usb  # noqa: E402
from raspberry_bridge_usb import Bridge, parse_port  # noqa: E402
from test_electrorex import FakeGateway, ROUTE, SECRET, VECTORS  # noqa: E402


class FakeLink:
    def __init__(self, route):
        self.path = "/dev/fake0"
        self.route = route
        self.written = []
        self.connected = True

    def write_frame(self, frame):
        self.written.append(frame)
        return True


def make_bridge(url):
    bridge = Bridge(url, SECRET, [("/dev/fake0", ROUTE)], poll_interval=0.1, timeout=2)
    link = FakeLink(ROUTE)
    bridge.links = [link]
    bridge._route_links = {ROUTE: link}
    return bridge, link


def wait_for(predicate, timeout=5.0):
    deadline = time.time() + timeout
    while time.time() < deadline:
        if predicate():
            return True
        time.sleep(0.02)
    return False


class LineHandlingTests(unittest.TestCase):
    def test_filters_and_enriches_lines(self):
        bridge, link = make_bridge("http://127.0.0.1:9")
        bridge._handle_line(link, b"booting...\n")
        bridge._handle_line(link, b"{not json\n")
        bridge._handle_line(link, b'{"t":"AUTH_HELLO","route":"x/y/z"}\n')
        bridge._handle_line(link, b'{"t":"PING"}\n')
        bridge._handle_line(link, b'{"t":"SIGN_EVENT","value":"' + b"9" * 600 + b'"}\n')
        bridge._handle_line(link, b'{"t":"SIGN_EVENT","sp":"../evil","value":"1"}\n')
        self.assertEqual(len(bridge._queue), 0)

        bridge._handle_line(link, b'{"t":"SIGN_EVENT","value":"1","route":"mallory/other/sp9"}\n')
        bridge._handle_line(link, b'{"t":"SIGN_EVENT","event_id":"evt_x","sp":"sp2","value":"2"}\n')
        (r1, f1), (r2, f2) = list(bridge._queue)
        self.assertEqual(r1, ROUTE)
        self.assertNotIn("route", f1)
        self.assertRegex(f1["event_id"], r"^brg_")
        self.assertEqual(r2, ROUTE.rsplit("/", 1)[0] + "/sp2")
        self.assertEqual(f2["event_id"], "evt_x")
        self.assertIs(bridge._route_links[r2], link)

    def test_queue_is_bounded(self):
        bridge, link = make_bridge("http://127.0.0.1:9")
        bridge.queue_size = 3
        for i in range(5):
            bridge._handle_line(link, f'{{"t":"SIGN_EVENT","event_id":"e{i}"}}\n'.encode())
        self.assertEqual([f["event_id"] for _, f in bridge._queue], ["e2", "e3", "e4"])

    def test_parse_port(self):
        self.assertEqual(parse_port("/dev/ttyACM0=alice/srv/sp1"), ("/dev/ttyACM0", "alice/srv/sp1"))
        for bad in ["/dev/ttyACM0", "/dev/ttyACM0=alice/srv", "=alice/srv/sp1", "/dev/x=Alice/srv/sp1"]:
            with self.assertRaises(Exception):
                parse_port(bad)


class StoreAndForwardTests(unittest.TestCase):
    def test_flushes_in_order_after_outage_and_reports_results(self):
        # Start with an unreachable gateway, queue events, then bring the gateway up on that URL.
        gw = FakeGateway()
        url = gw.url
        gw.close()
        bridge, link = make_bridge(url)
        for i in range(3):
            bridge._handle_line(link, f'{{"t":"SIGN_EVENT","event_id":"evt_{i}","value":"{i}"}}\n'.encode())
        bridge._handle_line(link, b'{"t":"SIGN_EVENT","event_id":"evt_bad","value":"666"}\n')
        sender = threading.Thread(target=bridge._sender_loop, daemon=True)
        sender.start()
        time.sleep(0.3)
        self.assertEqual(len(bridge._queue), 4, "nothing is lost while the gateway is down")

        port = int(url.rsplit(":", 1)[1])
        from http.server import ThreadingHTTPServer

        revived = FakeGateway()
        revived.server.shutdown()
        revived.server.server_close()
        revived.server = ThreadingHTTPServer(("127.0.0.1", port), revived.server.RequestHandlerClass)
        threading.Thread(target=revived.server.serve_forever, daemon=True).start()
        try:
            self.assertTrue(wait_for(lambda: len(link.written) == 4, timeout=10))
            ids = [f["id"] for f in link.written]
            self.assertEqual(ids, ["evt_0", "evt_1", "evt_2", "evt_bad"])
            self.assertEqual([f["status"] for f in link.written], ["QUEUED"] * 3 + ["FAILED"])
            self.assertEqual(link.written[-1]["error"], "Daily limit reached")
            sent = [c["body"]["event_id"] for c in revived.calls if c["path"] == "/v1/hw/events"]
            self.assertEqual(sent, ["evt_0", "evt_1", "evt_2", "evt_bad"])
        finally:
            bridge.stop.set()
            revived.close()

    def test_wallet_lines_are_sent_and_answered(self):
        gw = FakeGateway()
        bridge, link = make_bridge(gw.url)
        gw.replies["/v1/hw/wallet/call"] = (429, {"error": "Daily spending limit"})
        threading.Thread(target=bridge._sender_loop, daemon=True).start()
        try:
            bridge._handle_line(link, b'{"t":"WALLET","action":"send","event_id":"p1","to":"0xbeef","amount":"0.01","junk":1}\n')
            bridge._handle_line(link, b'{"t":"WALLET","action":"call","event_id":"p2","contract":"0xbeef","function":"buy(uint256)","args":[7]}\n')
            bridge._handle_line(link, b'{"t":"WALLET","action":"withdraw","event_id":"p3"}\n')
            self.assertTrue(wait_for(lambda: len(link.written) == 3))
            self.assertEqual([(f["id"], f["status"]) for f in link.written], [("p1", "QUEUED"), ("p2", "FAILED"), ("p3", "FAILED")])
            self.assertEqual(link.written[1]["error"], "Daily spending limit")
            self.assertEqual(gw.calls[0]["body"], {"event_id": "p1", "to": "0xbeef", "amount": "0.01"})
            self.assertEqual(len(gw.calls), 2, "a limit is an answer: it is not retried")
        finally:
            bridge.stop.set()
            gw.close()

    def test_questions_are_answered_as_text_without_waiting_for_the_queue(self):
        gw = FakeGateway()
        wallet = "/v1/hw/wallet"
        gw.replies = {
            wallet: (200, {"address": "0xabc", "balance": "0.5"}),
            f"{wallet}/tokens/USDC": (200, {"balance": "5"}),
            f"{wallet}/incoming": (200, {"paid": True, "since": "1500", "received": "0"}),
            f"{wallet}/read": (200, {"result": ["7", True]}),
            f"{wallet}/sign": (200, {"signature": "0x51"}),
            f"{wallet}/actions/a1": (200, {"status": "TX_CONFIRMED", "error": None}),
            f"{wallet}/actions/a2": (200, {"status": "FAILED", "error": "sold out"}),
            f"{wallet}/tokens/DOGE": (400, {"error": "Unknown token"}),
        }
        bridge, link = make_bridge(gw.url)
        store = "0x" + "11" * 20
        questions = [
            ({"ask": "address"}, {"value": VECTORS["edge_record_event"]["device_wallet"]}),
            ({"ask": "balance"}, {"value": "0.5"}),
            ({"ask": "balance", "token": "USDC"}, {"value": "5"}),
            ({"ask": "incoming", "amount": "0.1", "since": "9"}, {"value": "1500", "paid": True}),
            ({"ask": "read", "contract": store, "function": "x() returns (uint256,bool)"}, {"value": '["7",true]'}),
            ({"ask": "sign", "message": "hi"}, {"value": "0x51"}),
            ({"ask": "action", "event_id": "a1"}, {"value": "TX_CONFIRMED"}),
            ({"ask": "action", "event_id": "a2"}, {"error": "sold out"}),
            ({"ask": "action", "event_id": "a3"}, {"value": "UNKNOWN"}),
            ({"ask": "balance", "token": "DOGE"}, {"error": "Unknown token"}),
            ({"ask": "nothing"}, {"error": "ask must be address, balance, incoming, read, sign or action."}),
        ]
        for i, (question, _) in enumerate(questions):
            bridge._handle_line(link, (json.dumps({"t": "ASK", "id": str(i), **question}) + "\n").encode())
        self.assertTrue(wait_for(lambda: len(link.written) == len(questions)))
        answers = {f["id"]: f for f in link.written}
        for i, (_, expected) in enumerate(questions):
            self.assertEqual(answers[str(i)], {"t": "ANSWER", "id": str(i), **expected})
        self.assertEqual(len(bridge._queue), 0)
        gw.close()
        bridge._handle_line(link, b'{"t":"ASK","id":"x","ask":"balance"}\n')
        self.assertTrue(wait_for(lambda: link.written[-1]["id"] == "x"))
        self.assertTrue(link.written[-1]["retry"])

    def test_a_payment_does_not_wait_for_hours_but_a_record_does(self):
        limit = raspberry_bridge_usb.WALLET_RETRY_SEC
        raspberry_bridge_usb.WALLET_RETRY_SEC = 0.2
        bridge, link = make_bridge("http://127.0.0.1:9")  # nobody answers there
        threading.Thread(target=bridge._sender_loop, daemon=True).start()
        try:
            bridge._handle_line(link, b'{"t":"WALLET","action":"send","event_id":"p1","to":"0xbeef","amount":"0.01"}\n')
            bridge._handle_line(link, b'{"t":"SIGN_EVENT","event_id":"e1","value":"1"}\n')
            self.assertTrue(wait_for(lambda: link.written, timeout=8))
            self.assertEqual((link.written[0]["id"], link.written[0]["status"]), ("p1", "FAILED"))
            time.sleep(0.3)
            self.assertEqual([f["event_id"] for _, f in bridge._queue], ["e1"])
        finally:
            raspberry_bridge_usb.WALLET_RETRY_SEC = limit
            bridge.stop.set()

    def test_commands_are_polled_written_once_and_acked(self):
        gw = FakeGateway()
        bridge, link = make_bridge(gw.url)
        threads = [threading.Thread(target=bridge._poll_loop, daemon=True),
                   threading.Thread(target=bridge._sender_loop, daemon=True)]
        for t in threads:
            t.start()
        try:
            self.assertTrue(wait_for(lambda: any(f.get("t") == "CMD" for f in link.written)))
            time.sleep(0.4)  # several more polls return the same unacked command
            cmds = [f for f in link.written if f.get("t") == "CMD"]
            self.assertEqual(len(cmds), 1)
            self.assertNotIn("route", cmds[0])  # the line of a small board has to be short
            bridge._handle_line(link, b'{"t":"ACK","id":"cmd_1","status":"OK","data":{"ok":1}}\n')
            self.assertTrue(wait_for(lambda: any(c["path"] == "/v1/hw/ack" for c in gw.calls)))
        finally:
            bridge.stop.set()
            gw.close()


if __name__ == "__main__":
    unittest.main()
