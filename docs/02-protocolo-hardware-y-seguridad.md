# 02 · Protocolo Hardware y Modelo de Seguridad (`Electrorex`)

Este documento define **qué datos viajan, cómo se conecta un `ESP8266`/`ESP32`/laptop `S1` con el servidor central (Render/Fly.io), y qué nivel de seguridad aplicar según la memoria real del hardware**.

---

## 1. Transporte y Formato de Datos

### Por qué **WSS (WebSocket sobre TLS) + JSON Compacto**
1. Funciona sobre el puerto estándar **443 (`wss://`)**, por lo que **funciona de forma nativa en Render** sin configuraciones exóticas y atraviesa redes domésticas, Wi-Fi universitarios y datos móviles sin abrir puertos.
2. Es bidireccional y de baja latencia (< 50 ms para enviar un comando `CMD` tras confirmarse la factura en Solana).
3. El mismo protocolo sirve tanto para un **`ESP8266` directo por Wi-Fi**, como para el **Agente `S1` en una laptop** (conectado por USB/Serial a varios `ESP8266`), como para el **Simulador Web en el navegador**.

---

## 2. Topologías de Conexión Soportadas en Demo y Producción

### Modo 1 · Conexión Directa por Wi-Fi (`nadevrix/direct/P1`)
- El **`ESP8266`** (que incluye Wi-Fi 2.4 GHz integrado) o **`ESP32`** abre directamente la conexión `WSS` contra el Gateway en la nube (`wss://gw.electrorex.../v1/connect`).
- Ideal cuando la placa tiene acceso a Wi-Fi (router o hotspot de la laptop).

### Modo 2 · Servidor Local Intermedio `S1` (`nadevrix/S1/P1..P4`) — Chips sin Red Propia
Cuando los microcontroladores (`P1`, `P2`, `P3`...) **no tienen módulo de red propio hacia Internet** y envían sus señales a un servidor central/local (`S1`, ej. tu laptop o Raspberry Pi por USB-Serial, RS-485, NRF24 o LAN local):

1. **Identificador Único por Chip:** Al dar de alta `P1` y `P2` en el Dashboard bajo el servidor `S1`, Electrorex asigna a cada uno un ID único (`route`: `nadevrix/S1/P1` y `nadevrix/S1/P2`), un `device_secret` y su **wallet Solana propia**.
2. **El puente hacia Electrorex (WSS o API HTTP):**
   - Cada microcontrolador incluye su etiqueta (`P1` o `P2`) en el mensaje local que manda al servidor `S1`.
   - El servidor `S1` (autenticado con su `server_key`) reenvía ese evento a la nube usando **WSS** o la **API REST de Hardware (`POST /v1/hw/events`)** indicando exactamente `"route": "nadevrix/S1/P1"`.
3. **Separación automática en Solana y en el Dashboard:**
   - Electrorex verifica que `P1` pertenece a `S1`, **firma en Solana Devnet usando la wallet única de `P1`** (nunca mezclándola con `P2`), y guarda el registro vinculado tanto al servidor `S1` como al dispositivo `P1`.
   - De inmediato, esa misma información queda disponible en la **API de Datos** para que el técnico informático la lea separada por chip (`P1` vs `P2`) o filtrada por servidor (`S1`).

### Opción Rápida HTTP (`POST /v1/hw/events`) para Chips o Servidores `S1`
Además del WebSocket (`WSS`, indispensable para recibir órdenes `CMD` en tiempo real), cualquier servidor `S1` o chip que solo necesite reportar eventos o pedir una firma en Solana puede usar un simple `POST` HTTPS:

```json
POST /v1/hw/events
Authorization: Bearer srv_live_S1_xxx   // o device_secret si es conexión directa
{
  "route": "nadevrix/S1/P1",
  "event_id": "evt_1044",
  "kind": "DEVICE_RECORD",
  "item_code": "vaca-042",
  "data": { "peso_kg": 420 }
}
```
Respuesta inmediata:
```json
{
  "status": "TX_CONFIRMED",
  "route": "nadevrix/S1/P1",
  "device_wallet": "7xK...11a",
  "tx_hash": "3pL8...zR9k"
}
```

---

## 3. Especificación de Tramas (Mensajes Exactos < 512 bytes)

### A. Handshake de Sesión (`AUTH_HELLO` → `AUTH_CHALLENGE` → `AUTH_VERIFY`)
Resuelve el arranque sin reloj RTC en placas como el `ESP8266`.

1. **Cliente → Gateway (`AUTH_HELLO`):**
```json
{
  "t": "AUTH_HELLO",
  "route": "nadevrix/S1/P1",
  "mode": "device",
  "chip_id": "A020A611CC22"
}
```
*(Si se conecta una laptop como puente `S1`, envía `"mode": "server"` y `"route": "nadevrix/S1"`.)*

2. **Gateway → Cliente (`AUTH_CHALLENGE`):**
```json
{
  "t": "AUTH_CHALLENGE",
  "challenge": "9f8c1e2a7b4d",
  "server_ts": 1795912345
}
```

3. **Cliente → Gateway (`AUTH_VERIFY`):**
```json
{
  "t": "AUTH_VERIFY",
  "route": "nadevrix/S1/P1",
  "nonce": 4294967297,
  "sig": "hmac_sha256_hex..."
}
```
El Gateway valida la firma y responde `AUTH_OK` (enviando comandos pendientes cuyo `expires_at` siga vigente).

---

### B. Compra Facturada en Solana → Orden al Hardware (`CMD`)
Cuando un usuario compra `"refresco"` (`2 USDC`) o `"coca-cola"` (`0.02 SOL`), el Gateway confirma la transacción en Solana Devnet y envía:

```json
{
  "t": "CMD",
  "id": "ord_01J9X7K2",
  "route": "nadevrix/S1/P1",
  "action": "DISPENSE",
  "item": {
    "sku": "refresco",
    "slot": 1,
    "qty": 1,
    "paid_amount": "2.00",
    "currency": "USDC"
  },
  "solana": {
    "tx": "5xK9...mP3q",
    "device_wallet": "7xK...11a"
  },
  "expires_at": 1795912405
}
```

---

### C. Confirmación Física (`ACK`)
```json
{
  "t": "ACK",
  "id": "ord_01J9X7K2",
  "route": "nadevrix/S1/P1",
  "status": "OK",
  "nonce": 4294967298,
  "sig": "hmac_sha256_hex..."
}
```
Si `expires_at` venció antes de reconectarse, el SDK responde `"status": "EXPIRED"` y no acciona el relé.

---

### D. El Microcontrolador Firma en Solana (`SIGN_EVENT` — Moneda Física o Sensor)
Cuando el `ESP8266` detecta que el usuario insertó moneda física (monedero electrónico) y eligió `"refresco"`, o cuando un sensor registra un estado (`"vaca-042"`), le indica al contrato **qué ítem (`item_code`) y cuánto (`amount`)** debe firmar con la wallet del chip:

```json
{
  "t": "SIGN_EVENT",
  "id": "evt_99102",
  "route": "nadevrix/S1/P1",
  "kind": "CASH_SALE",
  "item_code": "refresco",
  "amount": 2000000,
  "data": {
    "payment_method": "COIN_PHYSICAL",
    "pulses": 4,
    "slot": 1
  },
  "nonce": 4294967299,
  "ts": 1795912500,
  "sig": "hmac_sha256_hex..."
}
```
*(Para eventos de sensor sin venta física, ej. `"vaca-042"`, se usa `"kind": "DEVICE_RECORD"`, `"amount": 0` y en `"data"` van las métricas como `{"weight_kg": 418.5}`).*
El Gateway firma on-chain con la `device_wallet` de `P1` (+ `Fee Payer`) y responde:
```json
{
  "t": "TX_RESULT",
  "id": "evt_99102",
  "status": "TX_CONFIRMED",
  "tx": "3pL8...zR9k",
  "signer": "7xK...11a"
}
```

---

## 4. Niveles de Seguridad Realistas (Adaptados a `ESP8266`, `ESP32` y Render)

| Nivel | Hardware / Despliegue | Cómo se protege | Por qué este diseño |
| :--- | :--- | :--- | :--- |
| **Tier 1 (Default)** | **`ESP8266`** (~80 KB RAM), Arduino, **Render** (TLS terminado en balanceador) | **`WSS` (TLS 1.2)** con validación de certificado servidor + **`HMAC-SHA256`** por mensaje con `device_secret` + **`chip_id`** (`ESP.getChipId()`) + **`boot_epoch`** en Flash (`LittleFS`/`EEPROM`) | Evita cuelgues por falta de memoria (`OOM`) que ocurren con certificados cliente mTLS en ESP8266 y funciona 100% nativo sobre **Render**. |
| **Tier 2 (Avanzado)** | **`ESP32`** / `STM32` con **Fly.io TLS Passthrough** | Todo lo de Tier 1 + **mTLS opcional** con certificado cliente **ECDSA P-256** + `ESP.getEfuseMac()` + Flash Encryption / Secure Boot v2 | Para despliegues industriales con hardware moderno y proxy TCP passthrough. |
| **Tier 3 (Puente `S1`)** | **Laptop / Raspberry Pi (`S1`)** conectando `P1..Pn` por **USB/Serial/LAN** | `S1` autentica su túnel WSS con `server_secret` + `HMAC`; cada `P1..Pn` conserva su propio `device_secret` opcional (`ZERO_TRUST_RELAY`) o delega firma al puente local (`TRUSTED_GATEWAY`) | Permite conectar múltiples chips por USB/Serial a una laptop sin perder wallets, límites ni trazabilidad individual en Solana. |

---

## 5. Formato Canónico de Firma HMAC y Validación

```text
payload_hash = sha256_hex(canonical_json(data))
message      = "${route}|${chip_id}|${event_id}|${nonce}|${ts}|${payload_hash}"
sig          = hmac_sha256_hex(device_secret, message)
```

**Orden estricto en el Gateway:**
1. Validar firma `HMAC-SHA256`.
2. Consultar tabla de idempotencia `(device_id, event_id)`: si ya existe resultado previo, devolver el `TX_CONFIRMED` guardado (sin cobrar ni ejecutar dos veces).
3. Si el `event_id` es nuevo, exigir `nonce > device.last_nonce` (anti-replay) y verificar **Circuit Breaker** + `is_active`.

---

## 6. Estados Devueltos al Técnico Electrónico

- `HW_CONNECTED` / `HW_DISCONNECTED`
- `TX_PENDING` — Transacción enviada a Solana Devnet.
- `TX_CONFIRMED` — Confirmada en RPC (con `tx_hash`).
- `ERR_NO_SIGNAL` — Sin conexión Wi-Fi/Serial/Gateway (ejecutar respaldo local).
- `ERR_TIMEOUT` — Respuesta tardía fuera de ventana.
- `ERR_RATE_LIMITED` / `ERR_DEVICE_PAUSED` — Bloqueado por límite diario o Kill Switch.
