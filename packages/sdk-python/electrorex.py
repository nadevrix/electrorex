"""Electrorex Python SDK: a wallet on Arbitrum for a Raspberry Pi, a Linux box or a script.

The device says what it wants to do; Electrorex keeps the key, signs and pays the
network fee. Implements docs/02-hardware-protocol.md with only the Python standard
library (Python >= 3.9).

Level 2 devices (``EDGE_ECDSA``) sign their events locally with EIP-712; that
part needs the optional ``eth-account`` package (``pip install eth-account``).

Quick start::

    from electrorex import ElectrorexDevice

    device = ElectrorexDevice("http://localhost:4000", "alice/my-project/kiosk", "sec_live_...")
    print(device.wallet.address, device.wallet.balance())
    order = device.wallet.call(store, "buy(uint256)", [7], value="0.002")
    device.wallet.wait(order)
"""

from __future__ import annotations

import hashlib
import hmac
import json
import os
import re
import time as _time
import urllib.error
import urllib.parse
import urllib.request
from typing import Any, Dict, Mapping, Optional, Tuple, Union

__all__ = [
    "DeviceWallet",
    "ElectrorexDevice",
    "ElectrorexError",
    "EVENT_ID_PATTERN",
    "ROUTE_PATTERN",
    "VALUE_PATTERN",
    "compute_device_id",
    "encode_value",
    "generate_event_id",
    "authorization_hash",
    "sign_edge_authorization",
    "sign_edge_event",
    "sign_edge_intent",
    "sign_request",
    "sign_ws_challenge",
    "verify_webhook_signature",
]

__version__ = "0.3.0"

VALUE_PATTERN = re.compile(r"^-?\d{1,60}(\.\d{1,18})?$")
EVENT_ID_PATTERN = re.compile(r"^[A-Za-z0-9_.:-]{1,64}$")
ROUTE_PATTERN = re.compile(r"^[a-z0-9_-]{1,24}/[a-z0-9_-]{1,24}/[a-z0-9_-]{1,24}$")

EVENT_KIND_CODE = {"CASH_SALE": 0, "DEVICE_RECORD": 1}
EIP712_DOMAIN_NAME = "ElectrorexRegistry"
EIP712_DOMAIN_VERSION = "2"
ACCOUNT_DOMAIN_NAME = "ElectrorexDeviceAccount"
ACCOUNT_DOMAIN_VERSION = "1"

# Correct the local clock when the gateway clock differs by more than this many seconds.
_CLOCK_CORRECTION_THRESHOLD_SEC = 5

JsonDict = Dict[str, Any]


class ElectrorexError(Exception):
    """Raised for gateway errors (``{"error": "..."}`` bodies) and network failures.

    ``status`` is the HTTP status code, or ``0`` when the gateway was unreachable.
    """

    def __init__(self, status: int, message: str, body: Any = None) -> None:
        super().__init__(f"[{status}] {message}" if status else message)
        self.status = status
        self.message = message
        self.body = body

    @property
    def is_transient(self) -> bool:
        """True for failures worth retrying later (network, timeouts, rate limits, 5xx)."""
        return self.status == 0 or self.status in (408, 425, 429) or self.status >= 500


# ---------------------------------------------------------------------------
# Signed requests (spec §3.1) and WebSocket auth (spec §4)
# ---------------------------------------------------------------------------


def _hmac_hex(secret: str, message: Union[str, bytes]) -> str:
    data = message.encode("utf-8") if isinstance(message, str) else message
    return hmac.new(secret.encode("utf-8"), data, hashlib.sha256).hexdigest()


def sign_request(
    secret: str,
    route: str,
    method: str,
    path: str,
    body: Union[str, bytes] = "",
    timestamp: Optional[int] = None,
) -> JsonDict:
    """Sign a hardware request (signed mode). The secret never travels.

    ``canonical = "<timestamp>.<METHOD>.<path>.<route>.<raw body>"``.
    Returns ``{"timestamp", "canonical", "signature", "headers"}``.
    """
    ts = int(_time.time()) if timestamp is None else int(timestamp)
    raw = body.decode("utf-8") if isinstance(body, bytes) else (body or "")
    clean_path = path.split("?", 1)[0]
    canonical = f"{ts}.{method.upper()}.{clean_path}.{route}.{raw}"
    signature = _hmac_hex(secret, canonical)
    return {
        "timestamp": ts,
        "canonical": canonical,
        "signature": signature,
        "headers": {
            "X-Electrorex-Route": route,
            "X-Electrorex-Timestamp": str(ts),
            "X-Electrorex-Signature": signature,
        },
    }


def sign_ws_challenge(secret: str, challenge: str, route: str) -> str:
    """Answer to a WebSocket ``AUTH_CHALLENGE``: ``HMAC-SHA256(secret, challenge + "." + route)``."""
    return _hmac_hex(secret, f"{challenge}.{route}")


# ---------------------------------------------------------------------------
# Field encoding (spec §3.3)
# ---------------------------------------------------------------------------


def normalize_value(value: Any) -> str:
    """Return the decimal string sent on the wire (``"−3"`` -> ``"-3"``), validating it."""
    if isinstance(value, bool):
        raise ValueError("value must be a decimal string, not a boolean")
    text = str(value).strip().replace("−", "-", 1)
    if not VALUE_PATTERN.match(text):
        raise ValueError(
            f"Invalid value {value!r}: expected a decimal string matching {VALUE_PATTERN.pattern} "
            "(pass strings such as '5.00' to avoid float formatting surprises)"
        )
    return text


def encode_value(value: Any) -> Tuple[int, int]:
    """Losslessly encode a decimal string as ``(int256 value, uint8 decimals)``.

    ``"-3.25"`` -> ``(-325, 2)``; ``"12"`` -> ``(12, 0)``.
    """
    text = normalize_value(value)
    negative = text.startswith("-")
    digits = text[1:] if negative else text
    whole, _, fraction = digits.partition(".")
    magnitude = int(whole + fraction)
    return (-magnitude if negative else magnitude, len(fraction))


def generate_event_id(prefix: str = "evt") -> str:
    """Collision-resistant ``event_id`` such as ``evt_lq3k9x_8f2a1c0d9e7b``."""
    millis = int(_time.time() * 1000)
    base36 = ""
    while millis:
        millis, rem = divmod(millis, 36)
        base36 = "0123456789abcdefghijklmnopqrstuvwxyz"[rem] + base36
    return f"{prefix}_{base36 or '0'}_{os.urandom(6).hex()}"


# ---------------------------------------------------------------------------
# Optional EVM helpers (need eth-account)
# ---------------------------------------------------------------------------


def _require_eth_account():
    try:
        from eth_account import Account  # type: ignore
        from eth_account.messages import encode_typed_data  # type: ignore
        from eth_utils import keccak, to_checksum_address  # type: ignore
    except ImportError as exc:  # pragma: no cover - exercised only without the extra
        raise ImportError(
            "Edge signing and device ids need the optional 'eth-account' package: "
            "pip install 'eth-account>=0.10'"
        ) from exc
    return Account, encode_typed_data, keccak, to_checksum_address


def _hex_to_bytes(value: str) -> bytes:
    return bytes.fromhex(value[2:] if value.startswith(("0x", "0X")) else value)


def compute_device_id(owner: str, route: str) -> str:
    """On-chain device id: ``keccak256(abi.encode(owner, keccak256(utf8(route))))``. Needs eth-account."""
    _, _, keccak, _ = _require_eth_account()
    owner_bytes = _hex_to_bytes(owner)
    if len(owner_bytes) != 20:
        raise ValueError(f"Invalid owner address {owner!r}")
    encoded = owner_bytes.rjust(32, b"\x00") + keccak(text=route)
    return "0x" + keccak(encoded).hex()


_RECORD_EVENT_TYPE = [
    {"name": "deviceId", "type": "bytes32"},
    {"name": "kind", "type": "uint8"},
    {"name": "subjectHash", "type": "bytes32"},
    {"name": "value", "type": "int256"},
    {"name": "decimals", "type": "uint8"},
    {"name": "unit", "type": "string"},
    {"name": "payloadHash", "type": "bytes32"},
    {"name": "nonce", "type": "uint64"},
    {"name": "deadline", "type": "uint256"},
]

_EXECUTE_TYPE = [
    {"name": "deviceId", "type": "bytes32"},
    {"name": "calls", "type": "Call[]"},
    {"name": "payloadHash", "type": "bytes32"},
    {"name": "nonce", "type": "uint256"},
    {"name": "deadline", "type": "uint256"},
]

_CALL_TYPE = [
    {"name": "target", "type": "address"},
    {"name": "value", "type": "uint256"},
    {"name": "data", "type": "bytes"},
]

_EIP712_DOMAIN_TYPE = [
    {"name": "name", "type": "string"},
    {"name": "version", "type": "string"},
    {"name": "chainId", "type": "uint256"},
    {"name": "verifyingContract", "type": "address"},
]


def _hex0x(value: Any) -> str:
    text = value.hex() if isinstance(value, (bytes, bytearray)) else str(value)
    return text if text.startswith("0x") else "0x" + text


def _sign_typed(private_key: str, domain: JsonDict, types: JsonDict, primary_type: str, message: JsonDict) -> JsonDict:
    Account, encode_typed_data, _, _ = _require_eth_account()
    typed = {
        "types": {"EIP712Domain": _EIP712_DOMAIN_TYPE, **types},
        "primaryType": primary_type,
        "domain": domain,
        "message": message,
    }
    signable = encode_typed_data(full_message=typed)
    signed = Account.sign_message(signable, private_key=private_key)
    return {
        "signature": _hex0x(signed.signature),
        "digest": _hex0x(signed.message_hash),
        "signer": Account.from_key(private_key).address,
    }


def sign_edge_event(
    private_key: str,
    *,
    chain_id: int,
    registry: str,
    device_id: str,
    kind: str = "DEVICE_RECORD",
    subject: str = "event",
    value: Any = "0",
    unit: str = "UNIT",
    data_json: str = "{}",
    nonce: int,
    deadline: int,
) -> JsonDict:
    """Sign a ``RecordEvent`` for the registry (Level 2, ``EDGE_ECDSA``). Needs eth-account.

    Returns ``{"signature": "0x<130 hex>", "digest": "0x…", "signer": "0x…"}``.
    """
    _, _, keccak, to_checksum_address = _require_eth_account()
    if kind not in EVENT_KIND_CODE:
        raise ValueError(f"Unknown kind {kind!r}; expected one of {sorted(EVENT_KIND_CODE)}")
    int_value, decimals = encode_value(value)
    message = {
        "deviceId": _hex_to_bytes(device_id),
        "kind": EVENT_KIND_CODE[kind],
        "subjectHash": keccak(text=subject),
        "value": int_value,
        "decimals": decimals,
        "unit": unit,
        "payloadHash": keccak(text=data_json),
        "nonce": int(nonce),
        "deadline": int(deadline),
    }
    domain = {
        "name": EIP712_DOMAIN_NAME,
        "version": EIP712_DOMAIN_VERSION,
        "chainId": int(chain_id),
        "verifyingContract": to_checksum_address(registry),
    }
    return _sign_typed(private_key, domain, {"RecordEvent": _RECORD_EVENT_TYPE}, "RecordEvent", message)


def sign_edge_intent(
    private_key: str,
    *,
    chain_id: int,
    device_wallet: str,
    device_id: str,
    target: Optional[str] = None,
    call_data: Optional[str] = None,
    calls: Optional[list] = None,
    data_json: str = "{}",
    nonce: int,
    deadline: int,
) -> JsonDict:
    """Sign an ``ElectrorexDeviceAccount`` ``Execute`` message (contract intent). Needs eth-account.

    The domain is ``{name: "ElectrorexDeviceAccount", version: "1", chainId, verifyingContract: device_wallet}``
    because the device wallet itself runs the account code (EIP-7702). Pass a single call as
    ``target`` + ``call_data`` (value 0), or a batch as ``calls=[{"target", "value", "data"}]``.
    ``nonce`` is the sequential account nonce (``account_nonce`` in ``/v1/hw/identity``).
    """
    _, _, keccak, to_checksum_address = _require_eth_account()
    if calls is None:
        if not target or not call_data:
            raise ValueError("Provide target + call_data, or calls")
        calls = [{"target": target, "value": 0, "data": call_data}]
    if not calls:
        raise ValueError("Execute needs at least one call")
    message = {
        "deviceId": _hex_to_bytes(device_id),
        "calls": [
            {
                "target": to_checksum_address(call["target"]),
                "value": int(call.get("value", 0)),
                "data": _hex_to_bytes(call["data"]),
            }
            for call in calls
        ],
        "payloadHash": keccak(text=data_json),
        "nonce": int(nonce),
        "deadline": int(deadline),
    }
    domain = {
        "name": ACCOUNT_DOMAIN_NAME,
        "version": ACCOUNT_DOMAIN_VERSION,
        "chainId": int(chain_id),
        "verifyingContract": to_checksum_address(device_wallet),
    }
    return _sign_typed(private_key, domain, {"Execute": _EXECUTE_TYPE, "Call": _CALL_TYPE}, "Execute", message)


def _rlp_bytes(data: bytes) -> bytes:
    if len(data) == 1 and data[0] < 0x80:
        return data
    if len(data) < 56:
        return bytes([0x80 + len(data)]) + data
    length = len(data).to_bytes((len(data).bit_length() + 7) // 8, "big")
    return bytes([0xB7 + len(length)]) + length + data


def _rlp_list(items: list) -> bytes:
    payload = b"".join(items)
    if len(payload) < 56:
        return bytes([0xC0 + len(payload)]) + payload
    length = len(payload).to_bytes((len(payload).bit_length() + 7) // 8, "big")
    return bytes([0xF7 + len(length)]) + length + payload


def _rlp_uint(value: int) -> bytes:
    return _rlp_bytes(value.to_bytes((value.bit_length() + 7) // 8, "big") if value else b"")


def authorization_hash(chain_id: int, address: str, nonce: int = 0) -> str:
    """EIP-7702 authorization hash ``keccak256(0x05 || rlp([chain_id, address, nonce]))``. Needs eth-account."""
    _, _, keccak, _ = _require_eth_account()
    encoded = _rlp_list([_rlp_uint(int(chain_id)), _rlp_bytes(_hex_to_bytes(address)), _rlp_uint(int(nonce))])
    return "0x" + keccak(b"\x05" + encoded).hex()


def sign_edge_authorization(private_key: str, *, chain_id: int, account_impl: str, nonce: int = 0) -> JsonDict:
    """Sign the EIP-7702 authorization delegating the device wallet to ``account_impl``. Needs eth-account.

    Returns the wire format of the ``authorization`` field of ``POST /v1/hw/intents``:
    ``{"chain_id", "address", "nonce", "r", "s", "y_parity"}``. Sent once, with the first intent.
    """
    Account, _, _, to_checksum_address = _require_eth_account()
    address = to_checksum_address(account_impl)
    digest = bytes.fromhex(authorization_hash(chain_id, address, nonce)[2:])
    sign_hash = getattr(Account, "unsafe_sign_hash", None) or getattr(Account, "signHash")
    signed = sign_hash(digest, private_key=private_key)
    v = int(signed.v)
    return {
        "chain_id": int(chain_id),
        "address": address,
        "nonce": int(nonce),
        "r": "0x" + int(signed.r).to_bytes(32, "big").hex(),
        "s": "0x" + int(signed.s).to_bytes(32, "big").hex(),
        "y_parity": v - 27 if v >= 27 else v,
    }


# ---------------------------------------------------------------------------
# Webhooks (docs/04-platform-api.md §3)
# ---------------------------------------------------------------------------


def _header(headers: Mapping[str, Any], name: str) -> Optional[str]:
    getter = getattr(headers, "get", None)
    lower = name.lower()
    for key in list(headers.keys()):
        if str(key).lower() == lower:
            value = headers[key]
            if isinstance(value, (list, tuple)):
                value = value[0] if value else None
            return None if value is None else str(value)
    if getter is not None:  # e.g. case-insensitive header objects
        value = getter(name)
        return None if value is None else str(value)
    return None


def verify_webhook_signature(
    raw_body: Union[bytes, str],
    headers_or_signature: Union[Mapping[str, Any], str],
    secret: str,
    timestamp: Union[str, int, None] = None,
    *,
    tolerance_sec: int = 300,
    now: Optional[int] = None,
) -> bool:
    """Verify an Electrorex webhook in constant time.

    Pass the **raw** request body exactly as received and either the request
    headers (any mapping; lookup is case-insensitive) or the signature header
    value plus ``timestamp``. Deliveries older (or newer) than ``tolerance_sec``
    are rejected.
    """
    if isinstance(headers_or_signature, str):
        signature = headers_or_signature
    else:
        signature = _header(headers_or_signature, "X-Electrorex-Signature") or ""
        timestamp = _header(headers_or_signature, "X-Electrorex-Timestamp")
    ts_text = str(timestamp if timestamp is not None else "").strip()
    if not secret or not signature or not re.fullmatch(r"\d{1,12}", ts_text):
        return False
    current = int(_time.time()) if now is None else int(now)
    if abs(current - int(ts_text)) > tolerance_sec:
        return False
    body = raw_body.encode("utf-8") if isinstance(raw_body, str) else bytes(raw_body)
    expected = _hmac_hex(secret, ts_text.encode("ascii") + b"." + body)
    provided = signature.strip()
    if provided.lower().startswith("sha256="):
        provided = provided[7:]
    return hmac.compare_digest(provided.lower().encode("ascii", "replace"), expected.encode("ascii"))


# ---------------------------------------------------------------------------
# Wallet (spec §3.6)
# ---------------------------------------------------------------------------


class DeviceWallet:
    """The wallet of a device, as ``device.wallet``. Amounts are text in whole units: ``"0.01"``."""

    def __init__(self, device: "ElectrorexDevice") -> None:
        self._device = device
        self._since: Dict[str, str] = {}  # what the wallet held when it began to charge, by token

    @property
    def address(self) -> str:
        """Address on Arbitrum, always the same."""
        return str(self._device.identity()["device_wallet"])

    def info(self) -> JsonDict:
        """Address, balance and the limits set by the owner."""
        return self._device._send("GET", "/v1/hw/wallet")

    def balance(self, token: Optional[str] = None) -> str:
        """Balance of ETH, or of a token by symbol (``"USDC"``) or address."""
        if token is None:
            return str(self.info()["balance"])
        return str(self._device._send("GET", "/v1/hw/wallet/tokens/" + urllib.parse.quote(token, safe=""))["balance"])

    def send(self, to: str, amount: Any, token: Optional[str] = None, event_id: Optional[str] = None) -> JsonDict:
        """Pay someone, in ETH or in a token."""
        body: JsonDict = {"to": to, "amount": self._amount(amount)}
        if token:
            body["token"] = token
        return self._act("send", body, event_id)

    def send_nft(
        self, contract: str, token_id: Union[int, str], to: str, quantity: int = 1, event_id: Optional[str] = None
    ) -> JsonDict:
        """Give an NFT that this wallet owns to someone else."""
        body: JsonDict = {"contract": contract, "token_id": str(token_id), "to": to}
        if quantity != 1:
            body["quantity"] = quantity
        return self._act("send-nft", body, event_id)

    def call(
        self,
        contract: str,
        function: str,
        args: Optional[list] = None,
        value: Any = None,
        event_id: Optional[str] = None,
    ) -> JsonDict:
        """Call any contract: ``call(store, "buy(uint256)", [7], value="0.002")``."""
        body: JsonDict = {"contract": contract, "function": function, "args": self._args(args)}
        if value is not None:
            body["value"] = self._amount(value)
        return self._act("call", body, event_id)

    def read(self, contract: str, function: str, args: Optional[list] = None) -> Any:
        """Read a contract for free: ``read(store, "priceOf(uint256) returns (uint256)", [7])``."""
        body = {"contract": contract, "function": function, "args": self._args(args)}
        return self._device._send("POST", "/v1/hw/wallet/read", body)["result"]

    def wait_for_payment(self, amount: Any, token: Optional[str] = None, timeout: float = 60, interval: float = 2) -> bool:
        """Charge someone: ``True`` once ``amount`` has reached this wallet, ``False`` if time ran out.

        Call it again to keep waiting: what arrived between two calls still counts, and what is
        paid above the price is kept for the next one. Do not spend from the wallet meanwhile.
        """
        key = (token or "").upper()
        body: JsonDict = {"amount": self._amount(amount)}
        if token:
            body["token"] = token
        deadline = _time.monotonic() + timeout
        while True:
            if key in self._since:
                body["since"] = self._since[key]
            reply = self._device._send("POST", "/v1/hw/wallet/incoming", body)
            self._since[key] = str(reply["since"])
            if reply["paid"]:
                return True
            if _time.monotonic() >= deadline:
                return False
            _time.sleep(interval)

    def sign(self, message: str) -> str:
        """Sign a text (EIP-191), for example to prove who this device is."""
        return str(self._device._send("POST", "/v1/hw/wallet/sign", {"message": message})["signature"])

    def status(self, event_id: str) -> JsonDict:
        return self._device._send("GET", f"/v1/hw/wallet/actions/{event_id}")

    def wait(self, action: Union[str, Mapping[str, Any]], timeout: float = 60, interval: float = 1) -> JsonDict:
        """Wait until an action is confirmed. Raises if it failed or did not finish in time."""
        event_id = action if isinstance(action, str) else str(action["event_id"])
        deadline = _time.monotonic() + timeout
        while True:
            status = self.status(event_id)
            if status["status"] == "TX_CONFIRMED":
                return status
            if status["status"] == "FAILED":
                raise ElectrorexError(0, status.get("error") or "The action failed.", status)
            if _time.monotonic() >= deadline:
                raise ElectrorexError(0, f"Action {event_id} is still {status['status']}. It was not cancelled.", status)
            _time.sleep(interval)

    # -- helpers -----------------------------------------------------------

    @staticmethod
    def _amount(value: Any) -> str:
        if isinstance(value, float):
            raise ValueError('Write amounts as text, such as "0.01": decimals in Python floats are not exact')
        return str(value)

    @staticmethod
    def _args(args: Optional[list]) -> list:
        # Large integers travel as text: JSON readers round them.
        def safe(item: Any) -> Any:
            if isinstance(item, (list, tuple)):
                return [safe(i) for i in item]
            return str(item) if isinstance(item, int) and not isinstance(item, bool) and abs(item) >= 2**53 else item

        return [safe(item) for item in args or []]

    def _act(self, action: str, body: JsonDict, event_id: Optional[str]) -> JsonDict:
        event_id = event_id or generate_event_id("act")
        if not EVENT_ID_PATTERN.match(event_id):
            raise ValueError(f"Invalid event_id {event_id!r}")
        return self._device._send("POST", f"/v1/hw/wallet/{action}", {"event_id": event_id, **body})


# ---------------------------------------------------------------------------
# Device client
# ---------------------------------------------------------------------------


class ElectrorexDevice:
    """Hardware-side client for one SP route.

    :param base_url: gateway URL, e.g. ``http://localhost:4000``.
    :param route: ``<username>/<server>/<sp>``.
    :param secret: Device Secret (``sec_live_…``) or Server Key (``srv_live_…``).
    :param edge_private_key: optional secp256k1 key (``0x`` + 64 hex) for ``EDGE_ECDSA`` SPs.
    :param timeout: per-request timeout in seconds.
    """

    def __init__(
        self,
        base_url: str,
        route: str,
        secret: str,
        edge_private_key: Optional[str] = None,
        timeout: float = 10,
        signature_ttl_sec: int = 3600,
    ) -> None:
        if not base_url:
            raise ValueError("base_url is required")
        if not ROUTE_PATTERN.match(route or ""):
            raise ValueError(f"Invalid route {route!r}: expected <username>/<server>/<sp>")
        if not secret:
            raise ValueError("secret (sec_live_… or srv_live_…) is required")
        self.base_url = base_url.rstrip("/")
        self.route = route
        self._secret = secret
        self.timeout = timeout
        self.signature_ttl_sec = signature_ttl_sec
        self.clock_offset_sec = 0
        self.wallet = DeviceWallet(self)
        self._identity: Optional[JsonDict] = None
        self._local_nonce = 0  # last registry nonce used for records
        self._next_account_nonce = 0  # next account nonce for intents
        self._authorization_accepted = False
        self._edge_key = edge_private_key
        if edge_private_key:
            Account = _require_eth_account()[0]
            self._edge_address = Account.from_key(edge_private_key).address  # validates the key early

    def __repr__(self) -> str:  # never print the secret
        mode = "edge" if self._edge_key else "custodial"
        return f"ElectrorexDevice(route={self.route!r}, base_url={self.base_url!r}, mode={mode})"

    # -- clock -------------------------------------------------------------

    def now(self) -> int:
        """Unix seconds corrected with the gateway clock offset."""
        return int(_time.time()) + self.clock_offset_sec

    def _adopt_server_time(self, server_time: Any) -> bool:
        try:
            server = int(float(server_time))
        except (TypeError, ValueError):
            return False
        if server <= 0:
            return False
        local = int(_time.time())
        if abs(server - (local + self.clock_offset_sec)) > _CLOCK_CORRECTION_THRESHOLD_SEC:
            self.clock_offset_sec = server - local
            return True
        return False

    # -- transport ---------------------------------------------------------

    def _open(self, request: urllib.request.Request) -> Tuple[int, Any, Any]:
        """Perform a request. Returns ``(status, parsed_body, headers)``; raises only on network errors."""
        try:
            with urllib.request.urlopen(request, timeout=self.timeout) as resp:
                raw = resp.read()
                status, headers = resp.status, resp.headers
        except urllib.error.HTTPError as err:
            raw = err.read() or b""
            status, headers = err.code, err.headers
        except (urllib.error.URLError, OSError) as err:
            reason = getattr(err, "reason", err)
            raise ElectrorexError(0, f"Network error calling {request.full_url}: {reason}") from err
        text = raw.decode("utf-8", errors="replace")
        try:
            body = json.loads(text) if text else None
        except ValueError:
            body = text
        return status, body, headers

    @staticmethod
    def _raise_for(status: int, body: Any) -> None:
        if 200 <= status < 300:
            return
        message = body.get("error") if isinstance(body, dict) and isinstance(body.get("error"), str) else None
        raise ElectrorexError(status, message or f"Gateway responded HTTP {status}", body)

    def _send(self, method: str, path: str, payload: Optional[JsonDict] = None) -> Any:
        body = "" if payload is None else json.dumps(payload, separators=(",", ":"), ensure_ascii=False)

        def attempt() -> Tuple[int, Any, Any]:
            signed = sign_request(self._secret, self.route, method, path, body, self.now())
            headers = {"Accept": "application/json", **signed["headers"]}
            if method == "POST":
                headers["Content-Type"] = "application/json"
            request = urllib.request.Request(
                self.base_url + path,
                data=body.encode("utf-8") if method == "POST" else None,
                headers=headers,
                method=method,
            )
            return self._open(request)

        status, data, headers = attempt()
        # Devices without RTC may have a wrong clock: adopt the gateway clock and retry once.
        if status == 401 and headers is not None and self._adopt_server_time(headers.get("X-Electrorex-Time")):
            status, data, headers = attempt()
        self._raise_for(status, data)
        return data

    # -- endpoints ---------------------------------------------------------

    def time(self) -> int:
        """``GET /v1/hw/time`` (public). Synchronizes the clock offset and returns gateway time."""
        request = urllib.request.Request(self.base_url + "/v1/hw/time", headers={"Accept": "application/json"})
        status, data, _ = self._open(request)
        self._raise_for(status, data)
        now = int(data["now"])
        self._adopt_server_time(now)
        return now

    def identity(self, refresh: bool = False) -> JsonDict:
        """``GET /v1/hw/identity`` (cached; pass ``refresh=True`` to reload)."""
        if self._identity is None or refresh:
            identity = self._send("GET", "/v1/hw/identity")
            self._adopt_server_time(identity.get("server_time"))
            self._identity = identity
        return self._identity

    def record_event(
        self,
        subject: str = "event",
        value: Any = "0",
        unit: str = "UNIT",
        data: Optional[JsonDict] = None,
        kind: str = "DEVICE_RECORD",
        event_id: Optional[str] = None,
        data_json: Optional[str] = None,
    ) -> JsonDict:
        """``POST /v1/hw/events``. Reuse ``event_id`` when retrying the same physical event."""
        event_id = event_id or generate_event_id()
        if not EVENT_ID_PATTERN.match(event_id):
            raise ValueError(f"Invalid event_id {event_id!r}")
        if kind not in EVENT_KIND_CODE:
            raise ValueError(f"Unknown kind {kind!r}; expected one of {sorted(EVENT_KIND_CODE)}")
        value_text = normalize_value(value)
        if data_json is None:
            data_json = json.dumps(data or {}, separators=(",", ":"), ensure_ascii=False)
        body: JsonDict = {
            "event_id": event_id,
            "kind": kind,
            "subject": subject,
            "value": value_text,
            "unit": unit,
            "data_json": data_json,
        }
        if self._edge_key:
            identity, nonce, deadline = self._next_edge_context()
            signed = sign_edge_event(
                self._edge_key,
                chain_id=identity["chain_id"],
                registry=identity["registry"],
                device_id=identity["device_id"],
                kind=kind,
                subject=subject,
                value=value_text,
                unit=unit,
                data_json=data_json,
                nonce=nonce,
                deadline=deadline,
            )
            body.update(signature=signed["signature"], nonce=nonce, deadline=deadline)
        return self._send("POST", "/v1/hw/events", body)

    def call_contract(
        self,
        contract_target: str,
        function_name: Optional[str] = None,
        args: Optional[list] = None,
        call_data: Optional[str] = None,
        data: Optional[JsonDict] = None,
        event_id: Optional[str] = None,
        data_json: Optional[str] = None,
    ) -> JsonDict:
        """``POST /v1/hw/intents``.

        Custodial SPs pass ``function_name`` + ``args`` (the gateway encodes them with the
        ABI stored in the dashboard). Edge SPs must pass the exact ``call_data`` they sign.
        """
        event_id = event_id or generate_event_id("int")
        if not EVENT_ID_PATTERN.match(event_id):
            raise ValueError(f"Invalid event_id {event_id!r}")
        if not function_name and not call_data:
            raise ValueError("Provide function_name (+ args) or call_data")
        if not contract_target:
            raise ValueError("contract_target is required")
        if data_json is None:
            data_json = json.dumps(data or {}, separators=(",", ":"), ensure_ascii=False)
        body: JsonDict = {"event_id": event_id, "contract_target": contract_target, "data_json": data_json}
        if call_data:
            body["call_data"] = call_data
        else:
            body.update(function_name=function_name, args=list(args or []))
        if self._edge_key:
            if not call_data:
                raise ValueError("Edge devices must sign the exact calldata: pass call_data='0x…'")
            identity = self._checked_edge_identity()
            if not identity.get("account_impl"):
                raise ElectrorexError(0, "The gateway reports no account_impl; edge intents need it")
            # Account nonces are sequential: use the next unused one, never a gap.
            nonce = max(self._next_account_nonce, int(identity.get("account_nonce") or 0))
            deadline = self.now() + self.signature_ttl_sec
            signed = sign_edge_intent(
                self._edge_key,
                chain_id=identity["chain_id"],
                device_wallet=identity["device_wallet"],
                device_id=identity["device_id"],
                target=contract_target,
                call_data=call_data,
                data_json=data_json,
                nonce=nonce,
                deadline=deadline,
            )
            body.update(signature=signed["signature"], nonce=nonce, deadline=deadline)
            needs_authorization = not identity.get("account_delegated") and not self._authorization_accepted
            if needs_authorization:
                body["authorization"] = sign_edge_authorization(
                    self._edge_key, chain_id=identity["chain_id"], account_impl=identity["account_impl"], nonce=0
                )
            res = self._send("POST", "/v1/hw/intents", body)
            self._next_account_nonce = nonce + 1
            if needs_authorization:
                self._authorization_accepted = True
            return res
        return self._send("POST", "/v1/hw/intents", body)

    def poll_command(self) -> Optional[JsonDict]:
        """``GET /v1/hw/commands/poll``. Returns the oldest pending command, or ``None``."""
        res = self._send("GET", "/v1/hw/commands/poll")
        return res if isinstance(res, dict) and res.get("t") == "CMD" else None

    def is_command_expired(self, command: Mapping[str, Any]) -> bool:
        """Devices must refuse commands whose ``expires_at`` is not in the future."""
        try:
            return int(command.get("expires_at", 0)) <= self.now()
        except (TypeError, ValueError):
            return True

    def ack(self, command_id: str, status: str = "OK", data: Optional[JsonDict] = None) -> JsonDict:
        """``POST /v1/hw/ack`` with ``status`` in ``OK`` / ``FAILED`` / ``EXPIRED``."""
        if status not in ("OK", "FAILED", "EXPIRED"):
            raise ValueError("status must be OK, FAILED or EXPIRED")
        return self._send("POST", "/v1/hw/ack", {"id": command_id, "status": status, "data": data or {}})

    # -- edge --------------------------------------------------------------

    def _checked_edge_identity(self) -> JsonDict:
        identity = self.identity()
        if identity.get("signing_mode") != "EDGE_ECDSA":
            raise ElectrorexError(
                0,
                f"SP {self.route} is {identity.get('signing_mode')}; drop edge_private_key or recreate the SP as EDGE_ECDSA",
            )
        if str(identity.get("device_wallet", "")).lower() != self._edge_address.lower():
            raise ElectrorexError(
                0,
                f"edge_private_key controls {self._edge_address}, but the SP is registered with wallet "
                f"{identity.get('device_wallet')}",
            )
        return identity

    def _next_edge_context(self) -> Tuple[JsonDict, int, int]:
        identity = self._checked_edge_identity()
        if not identity.get("registry"):
            raise ElectrorexError(0, "The gateway reports no registry address; edge signatures need one")
        # Registry nonces must strictly increase; gaps are allowed.
        nonce = max(self._local_nonce, int(identity.get("last_nonce") or 0)) + 1
        self._local_nonce = nonce
        return identity, nonce, self.now() + self.signature_ttl_sec
