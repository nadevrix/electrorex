"""Raspberry Pi / Linux USB-Serial Bridge for Electrorex.

Reads JSON lines emitted by Arduino / ESP8266 devices connected via USB
(`rex.beginSerial(...)`) and forwards them to Electrorex Cloud Gateway.
Requires `pyserial` only if reading serial ports (`pip install pyserial`).
"""

from __future__ import annotations

import json
import os
import time
from electrorex import ElectrorexClient

GATEWAY_URL = os.environ.get("ELECTROREX_URL", "http://localhost:4000")
SERVER_KEY = os.environ.get("ELECTROREX_SERVER_KEY", "srv_live_TU_SERVER_KEY")
SERIAL_PORT = os.environ.get("ELECTROREX_PORT", "/dev/ttyUSB0")
BAUD_RATE = int(os.environ.get("ELECTROREX_BAUD", "115200"))


def main() -> None:
    try:
        import serial  # type: ignore
    except ImportError as exc:
        raise SystemExit("Install pyserial for USB bridge: pip install pyserial") from exc

    client = ElectrorexClient(base_url=GATEWAY_URL, hw_secret=SERVER_KEY)
    print(f"[Electrorex RPi Bridge] Listening on {SERIAL_PORT} @ {BAUD_RATE} -> {GATEWAY_URL}")

    with serial.Serial(SERIAL_PORT, BAUD_RATE, timeout=1) as ser:
        while True:
            raw = ser.readline().decode("utf-8", errors="ignore").strip()
            if not raw or not raw.startswith("{"):
                time.sleep(0.05)
                continue
            try:
                msg = json.loads(raw)
                if msg.get("t") == "SIGN_EVENT":
                    res = client.sign_event(
                        route=msg["route"],
                        kind=msg.get("kind", "CASH_SALE"),
                        item_code=msg.get("item_code", "item"),
                        amount=msg.get("amount", "0"),
                        currency=msg.get("currency", "Bs"),
                        data=msg.get("data", {}),
                        event_id=msg.get("id"),
                    )
                    print("[Arbitrum Bridge OK]", res.get("status"), res.get("tx_hash"), res.get("explorer_url"))
            except Exception as err:
                print("[Bridge Error]", err)


if __name__ == "__main__":
    main()
