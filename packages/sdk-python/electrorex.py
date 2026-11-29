"""Official Electrorex Python SDK for Raspberry Pi & Linux Servers.

Uses only Python's standard library for HTTP calls and HMAC verification.
"""

from __future__ import annotations

import hashlib
import hmac
import json
import urllib.error
import urllib.parse
import urllib.request
import uuid
from typing import Any, Dict, Optional


class ElectrorexClient:
    """Client for hardware ingest (`sec_live_` / `srv_live_`) and Server Query API (`erx_live_`)."""

    def __init__(
        self,
        base_url: str,
        api_key: Optional[str] = None,
        hw_secret: Optional[str] = None,
    ) -> None:
        self.base_url = base_url.rstrip("/")
        self.api_key = api_key
        self.hw_secret = hw_secret

    def _request(
        self,
        method: str,
        path: str,
        body: Optional[Dict[str, Any]] = None,
        headers: Optional[Dict[str, str]] = None,
    ) -> Dict[str, Any]:
        req_headers = {"Content-Type": "application/json"}
        if headers:
            req_headers.update(headers)
        data = json.dumps(body).encode("utf-8") if body is not None else None
        req = urllib.request.Request(
            f"{self.base_url}{path}",
            data=data,
            headers=req_headers,
            method=method,
        )
        try:
            with urllib.request.urlopen(req, timeout=20) as resp:
                return json.loads(resp.read().decode("utf-8"))
        except urllib.error.HTTPError as err:
            raw = err.read().decode("utf-8", errors="replace")
            raise RuntimeError(f"Electrorex HTTP {err.code}: {raw}") from err

    def record_sale(
        self,
        route: str,
        item_code: str,
        amount: str | float | int,
        currency: str = "Bs",
        data: Optional[Dict[str, Any]] = None,
        event_id: Optional[str] = None,
        secret: Optional[str] = None,
    ) -> Dict[str, Any]:
        """Records a physical sale or free-currency event for Arbitrum under the device's EVM wallet."""
        return self.sign_event(
            route=route,
            kind="CASH_SALE",
            item_code=item_code,
            amount=amount,
            currency=currency,
            data=data,
            event_id=event_id,
            secret=secret,
        )

    def sign_event(
        self,
        route: str,
        kind: str,
        item_code: str,
        amount: str | float | int = 0,
        currency: str = "unidad",
        data: Optional[Dict[str, Any]] = None,
        event_id: Optional[str] = None,
        secret: Optional[str] = None,
    ) -> Dict[str, Any]:
        hw_secret = secret or self.hw_secret
        if not hw_secret:
            raise ValueError("Provide hw_secret (sec_live_... or srv_live_...)")
        return self._request(
            "POST",
            "/v1/hw/events",
            body={
                "id": event_id or f"py_{uuid.uuid4().hex[:12]}",
                "kind": kind,
                "item_code": item_code,
                "amount": str(amount),
                "currency": currency,
                "data": data or {},
            },
            headers={
                "X-Electrorex-Route": route,
                "X-Electrorex-Secret": hw_secret,
            },
        )

    def get_server_events(
        self, server_slug: str, device: Optional[str] = None, limit: int = 50
    ) -> Dict[str, Any]:
        if not self.api_key:
            raise ValueError("Provide api_key (erx_live_...) for Server Query API")
        qs = {"limit": str(limit)}
        if device:
            qs["device"] = device
        query = urllib.parse.urlencode(qs)
        return self._request(
            "GET",
            f"/v1/servers/{urllib.parse.quote(server_slug)}/events?{query}",
            headers={"Authorization": f"Bearer {self.api_key}"},
        )

    @staticmethod
    def verify_webhook_signature(secret: str, raw_body: bytes | str, header_sig: str) -> bool:
        body_bytes = raw_body.encode("utf-8") if isinstance(raw_body, str) else raw_body
        clean = header_sig.removeprefix("sha256=")
        expected = hmac.new(secret.encode("utf-8"), body_bytes, hashlib.sha256).hexdigest()
        return hmac.compare_digest(clean, expected)
