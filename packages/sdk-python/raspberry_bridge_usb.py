#!/usr/bin/env python3
"""Electrorex USB-serial <-> gateway bridge for Raspberry Pi and Linux.

Boards without network (Arduino Uno/Nano/Mega, STM32, ...) print one JSON object
per line over USB-serial (docs/02-hardware-protocol.md §7). This bridge owns the
Server Key, maps every serial port to an SP route and talks to the gateway with
signed HTTP requests:

  board -> bridge : WALLET, ASK, SIGN_EVENT, CALL_CONTRACT, ACK   (forwarded via HTTPS)
  bridge -> board : CMD (polled per route), TX_RESULT, ANSWER     (one JSON line each)

It survives unplugged boards (reconnect loop per port) and gateway outages
(bounded, ordered in-memory store-and-forward queue; events keep their event_id
so retries are idempotent).

Usage::

    python3 raspberry_bridge_usb.py --gateway https://gateway.example.com \\
        --key srv_live_... --port /dev/ttyACM0=alice/vending-north/sp1 \\
        [--port /dev/ttyUSB1=alice/vending-north/sp2] [--baud 115200]

Requires pyserial (``pip install pyserial``).
"""

from __future__ import annotations

import argparse
import collections
import json
import logging
import os
import re
import signal
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from typing import Any, Deque, Dict, List, Optional, Tuple

from electrorex import ROUTE_PATTERN, ElectrorexDevice, ElectrorexError, generate_event_id

LOG = logging.getLogger("electrorex.bridge")

MAX_LINE_BYTES = 512
MAX_ERROR_CHARS = 160
MAX_ANSWER_CHARS = 400
FORWARDED_TYPES = ("WALLET", "ASK", "SIGN_EVENT", "CALL_CONTRACT", "ACK")
WALLET_RETRY_SEC = 60
WALLET_FIELDS = ("to", "amount", "token", "contract", "token_id", "quantity", "function", "args", "value")
SP_PATTERN = re.compile(r"^[a-z0-9_-]{1,24}$")


class SerialLink:
    """One serial port, reopened forever in the background when the board is unplugged."""

    def __init__(self, path: str, route: str, baud: int, on_line, stop: threading.Event) -> None:
        self.path = path
        self.route = route
        self.baud = baud
        self._on_line = on_line
        self._stop = stop
        self._serial = None
        self._write_lock = threading.Lock()
        self.thread = threading.Thread(target=self._run, name=f"serial:{path}", daemon=True)

    @property
    def connected(self) -> bool:
        return self._serial is not None

    def start(self) -> None:
        self.thread.start()

    def write_frame(self, frame: Dict[str, Any]) -> bool:
        line = (json.dumps(frame, separators=(",", ":")) + "\n").encode("utf-8")
        with self._write_lock:
            port = self._serial
            if port is None:
                return False
            try:
                port.write(line)
                port.flush()
                return True
            except Exception as err:  # serial.SerialException, OSError
                LOG.warning("%s: write failed (%s)", self.path, err)
                return False

    def _run(self) -> None:
        import serial  # type: ignore

        backoff = 1.0
        while not self._stop.is_set():
            try:
                port = serial.Serial(self.path, self.baud, timeout=1)
            except Exception as err:
                LOG.warning("%s: cannot open (%s); retrying in %.0fs", self.path, err, backoff)
                self._stop.wait(backoff)
                backoff = min(backoff * 2, 30.0)
                continue
            LOG.info("%s: connected @ %d baud -> %s", self.path, self.baud, self.route)
            backoff = 1.0
            self._serial = port
            buffer = b""
            try:
                while not self._stop.is_set():
                    chunk = port.readline()
                    if not chunk:
                        continue
                    buffer += chunk
                    if not buffer.endswith(b"\n"):
                        if len(buffer) > MAX_LINE_BYTES * 4:
                            buffer = b""  # garbage without newline: resynchronize
                        continue
                    line, buffer = buffer, b""
                    self._on_line(self, line)
            except Exception as err:
                LOG.warning("%s: disconnected (%s)", self.path, err)
            finally:
                with self._write_lock:
                    self._serial = None
                try:
                    port.close()
                except Exception:
                    pass
            self._stop.wait(1.0)


class Bridge:
    def __init__(
        self,
        gateway: str,
        server_key: str,
        ports: List[Tuple[str, str]],
        baud: int = 115200,
        poll_interval: float = 2.0,
        queue_size: int = 1000,
        timeout: float = 10.0,
    ) -> None:
        self.gateway = gateway.rstrip("/")
        self.server_key = server_key
        self.poll_interval = poll_interval
        self.queue_size = queue_size
        self.timeout = timeout
        self.stop = threading.Event()
        self.links = [SerialLink(path, route, baud, self._handle_line, self.stop) for path, route in ports]
        # route -> link that last spoke for it (covers per-frame "sp" overrides)
        self._route_links: Dict[str, SerialLink] = {link.route: link for link in self.links}
        self._devices: Dict[str, ElectrorexDevice] = {}
        self._queue: Deque[Tuple[str, Dict[str, Any]]] = collections.deque()
        self._queued_at: Dict[int, float] = {}
        self._queue_cv = threading.Condition()
        self._lock = threading.Lock()
        # Questions do not wait behind the queue: a board stands still until it gets the answer.
        self._askers = ThreadPoolExecutor(max_workers=4, thread_name_prefix="ask")
        self._delivered: "collections.OrderedDict[str, float]" = collections.OrderedDict()

    # -- helpers -------------------------------------------------------------

    def device(self, route: str) -> ElectrorexDevice:
        with self._lock:
            dev = self._devices.get(route)
            if dev is None:
                dev = ElectrorexDevice(self.gateway, route, self.server_key, timeout=self.timeout)
                self._devices[route] = dev
            return dev

    def _link_for(self, route: str) -> Optional[SerialLink]:
        with self._lock:
            return self._route_links.get(route)

    def _to_board(self, route: str, frame: Dict[str, Any]) -> None:
        link = self._link_for(route)
        if frame.get("error"):
            frame["error"] = str(frame["error"])[:MAX_ERROR_CHARS]
        if link is None or not link.write_frame(frame):
            LOG.debug("%s: board offline, %s frame not written", route, frame.get("t"))

    # -- board -> gateway ------------------------------------------------------

    def _handle_line(self, link: SerialLink, raw: bytes) -> None:
        if len(raw) > MAX_LINE_BYTES + 2:
            LOG.warning("%s: dropped line longer than %d bytes", link.path, MAX_LINE_BYTES)
            return
        text = raw.decode("utf-8", errors="replace").strip()
        if not text:
            return
        if not text.startswith("{"):
            LOG.debug("%s board: %s", link.path, text)  # firmware debug output
            return
        try:
            frame = json.loads(text)
        except ValueError:
            LOG.warning("%s: dropped invalid JSON line", link.path)
            return
        if not isinstance(frame, dict):
            return
        kind = str(frame.get("t", ""))
        if kind.startswith("AUTH_"):
            LOG.warning("%s: dropped %s frame (boards never authenticate; the bridge does)", link.path, kind)
            return
        if kind not in FORWARDED_TYPES:
            LOG.warning("%s: dropped unsupported frame type %r", link.path, kind)
            return

        route = link.route
        sp = frame.pop("sp", None)
        if sp is not None:
            if not isinstance(sp, str) or not SP_PATTERN.match(sp):
                LOG.warning("%s: dropped frame with invalid sp override %r", link.path, sp)
                return
            route = route.rsplit("/", 1)[0] + "/" + sp
            with self._lock:
                self._route_links[route] = link
        frame.pop("route", None)  # a board can never choose a route outside its server

        if kind == "ASK":
            if frame.get("id"):
                self._askers.submit(self._answer, route, frame)
            return
        if kind != "ACK" and not frame.get("event_id"):
            # Assign the idempotency key now so every retry reuses it.
            frame["event_id"] = generate_event_id("brg")
        if kind == "ACK" and not frame.get("id"):
            LOG.warning("%s: dropped ACK without id", link.path)
            return
        self.enqueue(route, frame)

    def _answer(self, route: str, frame: Dict[str, Any]) -> None:
        reply: Dict[str, Any] = {"t": "ANSWER", "id": frame["id"]}
        try:
            reply.update(self._ask(self.device(route), frame))
        except ElectrorexError as err:
            reply["error"] = err.message
            if err.is_transient or err.status == 401:
                reply["retry"] = True
        except Exception as err:  # a wrong question must not stop the others
            reply["error"] = f"invalid question: {err}"
        self._to_board(route, reply)

    @staticmethod
    def _ask(dev: ElectrorexDevice, frame: Dict[str, Any]) -> Dict[str, Any]:
        """Every value goes back as text, as the gateway does with bridge-node."""
        wallet, ask = dev.wallet, frame.get("ask")
        if ask == "address":
            return {"value": wallet.address}
        if ask == "balance":
            return {"value": wallet.balance(frame.get("token"))}
        if ask == "incoming":
            body = {k: frame[k] for k in ("amount", "token", "since") if k in frame}
            res = dev._send("POST", "/v1/hw/wallet/incoming", body)
            return {"value": res["since"], "paid": res["paid"]}
        if ask == "read":
            result = wallet.read(frame["contract"], frame["function"], frame.get("args"))
            value = result if isinstance(result, str) else json.dumps(result, separators=(",", ":"))
            if len(json.dumps(value)) > MAX_ANSWER_CHARS:
                raise ElectrorexError(400, "The answer is too long for this board. Read something smaller.")
            return {"value": value}
        if ask == "sign":
            return {"value": wallet.sign(frame["message"])}
        if ask == "action":
            try:
                status = wallet.status(str(frame["event_id"]))
            except ElectrorexError as err:
                if err.status != 404:
                    raise
                return {"value": "UNKNOWN"}
            if status["status"] == "FAILED":
                raise ElectrorexError(400, status.get("error") or "The action failed.")
            return {"value": status["status"]}
        raise ElectrorexError(400, "ask must be address, balance, incoming, read, sign or action.")

    def enqueue(self, route: str, frame: Dict[str, Any]) -> None:
        with self._queue_cv:
            if len(self._queue) >= self.queue_size:
                old_route, old = self._queue.popleft()
                self._queued_at.pop(id(old), None)
                LOG.error("queue full (%d): dropped oldest %s %s for %s", self.queue_size, old.get("t"),
                          old.get("event_id") or old.get("id"), old_route)
            self._queue.append((route, frame))
            self._queued_at[id(frame)] = time.monotonic()
            self._queue_cv.notify()

    def _submit(self, route: str, frame: Dict[str, Any]) -> Optional[Dict[str, Any]]:
        dev = self.device(route)
        kind = frame["t"]
        if kind == "ACK":
            dev.ack(str(frame["id"]), str(frame.get("status", "OK")), frame.get("data") or {})
            return None
        if kind == "WALLET":
            action = str(frame.get("action"))
            if action not in ("send", "send-nft", "call"):
                raise ValueError(f"unknown wallet action {action!r}")
            body = {k: frame[k] for k in WALLET_FIELDS if k in frame}
            return dev.wallet._act(action, body, str(frame["event_id"]))
        if kind == "SIGN_EVENT":
            return dev.record_event(
                subject=str(frame.get("subject", "event")),
                value=frame.get("value", "0"),
                unit=str(frame.get("unit", "UNIT")),
                data=frame.get("data"),
                kind=str(frame.get("kind", "DEVICE_RECORD")),
                event_id=str(frame["event_id"]),
                data_json=frame.get("data_json"),
            )
        return dev.call_contract(
            contract_target=str(frame.get("contract_target", "")),
            function_name=frame.get("function_name"),
            args=frame.get("args"),
            call_data=frame.get("call_data"),
            data=frame.get("data"),
            event_id=str(frame["event_id"]),
            data_json=frame.get("data_json"),
        )

    def _sender_loop(self) -> None:
        backoff = 1.0
        while not self.stop.is_set():
            with self._queue_cv:
                while not self._queue and not self.stop.is_set():
                    self._queue_cv.wait(1.0)
                if self.stop.is_set():
                    return
                route, frame = self._queue[0]
            label = f"{frame['t']} {frame.get('event_id') or frame.get('id')} ({route})"
            try:
                res = self._submit(route, frame)
            except (ElectrorexError, ValueError) as err:
                if not isinstance(err, ElectrorexError):
                    err = ElectrorexError(400, f"invalid frame: {err}")
                # 401 means the Server Key itself is wrong or rotated: keep the data and retry
                # (the operator fixes the key) instead of dropping every queued sale.
                # A payment is not worth hours of retries, and a wallet over its limit is an answer.
                gives_up = frame["t"] == "WALLET" and (
                    err.status in (401, 429) or time.monotonic() - self._queued_at.get(id(frame), 0.0) > WALLET_RETRY_SEC
                )
                if (err.is_transient or err.status == 401) and not gives_up:
                    LOG.warning("gateway %s for %s: %s; %d queued, retrying in %.0fs",
                                "rejected credentials" if err.status == 401 else "unavailable",
                                label, err.message, len(self._queue), backoff)
                    self.stop.wait(backoff)
                    backoff = min(backoff * 2, 60.0)
                    continue
                LOG.error("gateway rejected %s: %s", label, err.message)
                self._pop(route, frame)
                if frame["t"] != "ACK":
                    self._to_board(route, {"t": "TX_RESULT", "id": frame["event_id"],
                                           "status": "FAILED", "tx": None, "error": err.message})
                continue
            except Exception:  # never let a bug kill the sender thread
                LOG.exception("unexpected error forwarding %s; dropping it", label)
                self._pop(route, frame)
                continue
            backoff = 1.0
            self._pop(route, frame)
            if res is not None:
                LOG.info("%s -> %s%s", label, res.get("status"), " (replay)" if res.get("cached") else "")
                self._to_board(route, {"t": "TX_RESULT", "id": res.get("event_id", frame["event_id"]),
                                       "status": res.get("status"), "tx": res.get("tx_hash")})
            else:
                LOG.info("%s -> acknowledged", label)

    def _pop(self, route: str, frame: Dict[str, Any]) -> None:
        with self._queue_cv:
            if self._queue and self._queue[0][1] is frame:
                self._queue.popleft()
            self._queued_at.pop(id(frame), None)

    # -- gateway -> board ----------------------------------------------------

    def _poll_loop(self) -> None:
        last_error = ""
        while not self.stop.is_set():
            with self._lock:
                routes = [r for r, link in self._route_links.items() if link.connected]
            for route in routes:
                try:
                    cmd = self.device(route).poll_command()
                    last_error = ""
                except ElectrorexError as err:
                    if err.message != last_error:
                        LOG.warning("command poll failed for %s: %s", route, err.message)
                        last_error = err.message
                    break  # gateway down: skip the other routes this round
                if cmd:
                    self._deliver_command(route, cmd)
            self.stop.wait(self.poll_interval)

    def _deliver_command(self, route: str, cmd: Dict[str, Any]) -> None:
        cmd_id = str(cmd.get("id", ""))
        now = time.time()
        # The gateway keeps returning a command until it is acknowledged:
        # write it once, then again only if the board stays silent for 15 s.
        if now - self._delivered.get(cmd_id, 0.0) < 15.0:
            return
        if self.device(route).is_command_expired(cmd):
            LOG.warning("%s: command %s expired before delivery", route, cmd_id)
            self.enqueue(route, {"t": "ACK", "id": cmd_id, "status": "EXPIRED", "data": {}})
            self._delivered[cmd_id] = now
            return
        frame = {k: v for k, v in cmd.items() if k != "route"}
        link = self._link_for(route)
        if link is not None and link.write_frame(frame):
            LOG.info("%s: CMD %s %s -> %s", route, cmd_id, cmd.get("action"), link.path)
            self._delivered[cmd_id] = now
            self._delivered.move_to_end(cmd_id)
            while len(self._delivered) > 512:
                self._delivered.popitem(last=False)

    # -- lifecycle -----------------------------------------------------------

    def run(self) -> None:
        LOG.info("Electrorex bridge -> %s (%d port(s))", self.gateway, len(self.links))
        for link in self.links:
            link.start()
        workers = [
            threading.Thread(target=self._sender_loop, name="sender", daemon=True),
            threading.Thread(target=self._poll_loop, name="poller", daemon=True),
        ]
        for worker in workers:
            worker.start()
        try:
            while not self.stop.is_set():
                self.stop.wait(1.0)
        finally:
            self.stop.set()
            self._askers.shutdown(wait=False)
            with self._queue_cv:
                self._queue_cv.notify_all()
                pending = len(self._queue)
            if pending:
                LOG.warning("stopping with %d unsent frame(s) in memory; they are lost", pending)
            LOG.info("bridge stopped")


def parse_port(value: str) -> Tuple[str, str]:
    path, sep, route = value.partition("=")
    if not sep or not path or not ROUTE_PATTERN.match(route):
        raise argparse.ArgumentTypeError(f"expected PATH=<username>/<server>/<sp>, got {value!r}")
    return path, route


def main(argv: Optional[List[str]] = None) -> int:
    parser = argparse.ArgumentParser(
        description="Electrorex USB-serial <-> gateway bridge (docs/02-hardware-protocol.md §7).",
    )
    parser.add_argument("--gateway", default=os.environ.get("ELECTROREX_GATEWAY", "http://localhost:4000"),
                        help="gateway base URL (env ELECTROREX_GATEWAY, default http://localhost:4000)")
    parser.add_argument("--key", default=os.environ.get("ELECTROREX_SERVER_KEY"),
                        help="Server Key srv_live_... (env ELECTROREX_SERVER_KEY)")
    parser.add_argument("--port", dest="ports", action="append", type=parse_port, default=[],
                        metavar="PATH=ROUTE", help="serial port and its SP route; repeat for several boards")
    parser.add_argument("--baud", type=int, default=115200, help="serial baud rate (default 115200)")
    parser.add_argument("--poll-interval", type=float, default=2.0, help="command poll period in seconds")
    parser.add_argument("--queue-size", type=int, default=1000, help="max frames kept while the gateway is down")
    parser.add_argument("-v", "--verbose", action="store_true", help="log board debug output too")
    args = parser.parse_args(argv)

    logging.basicConfig(level=logging.DEBUG if args.verbose else logging.INFO,
                        format="%(asctime)s %(levelname)-7s %(message)s", datefmt="%H:%M:%S")
    if not args.key:
        parser.error("--key (or ELECTROREX_SERVER_KEY) is required")
    if not args.ports:
        parser.error("at least one --port PATH=<username>/<server>/<sp> is required")
    servers = {route.rsplit("/", 1)[0] for _, route in args.ports}
    if len(servers) != 1:
        parser.error(f"all ports must belong to the same server (one Server Key), got {sorted(servers)}")
    try:
        import serial  # type: ignore  # noqa: F401
    except ImportError:
        parser.error("pyserial is required: pip install pyserial")

    bridge = Bridge(args.gateway, args.key, args.ports, baud=args.baud,
                    poll_interval=args.poll_interval, queue_size=args.queue_size)
    signal.signal(signal.SIGTERM, lambda *_: bridge.stop.set())
    try:
        bridge.run()
    except KeyboardInterrupt:
        bridge.stop.set()
    return 0


if __name__ == "__main__":
    sys.exit(main())
