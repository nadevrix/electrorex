# Electrorex Python SDK (Raspberry Pi & Linux)

## Uso rápido en Raspberry Pi / Servidor Linux

```python
from electrorex import ElectrorexClient

# 1) Reportar evento/venta desde sensor GPIO o servidor local hacia Solana Devnet
hw = ElectrorexClient(base_url="http://localhost:4000", hw_secret="srv_live_TU_SERVER_KEY")
res = hw.record_sale(
    route="tu_usuario/tu_servidor/sp1",
    item_code="CocaCola",
    amount="2",
    currency="Bs",
    data={"origen": "gpio_monedero"}
)
print("TX Solana:", res["tx_hash"], res["explorer_url"])

# 2) Consultar eventos RPC de ese Servidor desde tu backend usando API Key
api = ElectrorexClient(base_url="http://localhost:4000", api_key="erx_live_TU_API_KEY")
print(api.get_server_events("tu_servidor"))
```

## Puente USB-Serial (`raspberry_bridge_usb.py`)

```bash
pip install -r requirements.txt
ELECTROREX_URL=http://localhost:4000 \
ELECTROREX_SERVER_KEY=srv_live_... \
ELECTROREX_PORT=/dev/ttyUSB0 \
python3 raspberry_bridge_usb.py
```
