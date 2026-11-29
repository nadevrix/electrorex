# 02 · Protocolo Hardware, Topologías y Modelo de Seguridad (`Electrorex v2`)

Este documento define **cómo hablan los microcontroladores con el Gateway, cómo se autentican según su capacidad real de silicio y cómo se garantiza tolerancia a fallos físicos**.

---

## 1. Transporte de Red: `HTTPS` + `WSS` (Puerto 443)

1. **`HTTPS` (`POST /v1/hw/events` y `POST /v1/hw/intents`):**
   - Ideal para dispositivos que solo reportan eventos o disparan acciones de contrato de forma esporádica (`ESP8266`, `ESP32` con *deep sleep*, puentes `Raspberry Pi`).
2. **`WSS` (`wss://.../v1/connect`):**
   - Indispensable para comunicación bidireccional de baja latencia (< 50 ms) cuando el dispositivo también debe recibir comandos remotos `CMD` en tiempo real y devolver `ACK`.
   - Opera sobre puerto estándar **443 TLS**, atravesando routers comerciales, redes móviles 4G y firewalls sin abrir puertos locales.

---

## 2. Dos Modos de Firma según Capacidad del Hardware

Para que un evento físico sea verdaderamente descentralizado sin romper placas de bajos recursos, la lógica contempla dos niveles:

| Nivel | Hardware | Quién Firma | Modelo de Confianza |
| :--- | :--- | :--- | :--- |
| **Nivel 1 · Custodial HMAC (Default)** | **`ESP8266`** (~80 KB RAM), **`Arduino`** | El chip firma la trama con `HMAC-SHA256` (`Device Secret` o `Server Key`); el Gateway valida y firma la tx EVM con la llave custodiada del `SP`. | Cero peso criptográfico en el chip; datos inmutables en Arbitrum desde el instante del registro. |
| **Nivel 2 · Firma en Borde (`ECDSA`)** | **`ESP32`**, **`Raspberry Pi`**, **Linux** | El propio chip genera y guarda su clave `secp256k1` y firma el hash `EIP-712` en el silicio; el Gateway actúa únicamente como **Relayer / Fee Payer**. | **Descentralización total:** ni siquiera Electrorex ni el administrador del servidor pueden falsificar eventos del chip. |

*(En ambos niveles, el chip siempre opera con **`0 ETH`** de saldo; el Gateway cubre o gestiona el gas en Arbitrum).*

---

## 3. Flujo de Mensajes Compactos (< 512 bytes)

### A. Autenticación de Sesión WebSocket (`AUTH_HELLO` → `AUTH_CHALLENGE` → `AUTH_VERIFY`)
Resuelve la falta de reloj RTC confiable en placas como el `ESP8266`:
1. El hardware envía `route`, `chip_id` y modo (`device` o `server`).
2. El Gateway responde con un `challenge` efímero de un solo uso y `server_ts`.
3. El hardware responde con `nonce` monótono + firma `HMAC-SHA256` (o firma `ECDSA`).
4. El Gateway responde `AUTH_OK` y entrega comandos `CMD` pendientes cuyo `TTL` siga vigente.

### B. Reporte de Evento / Intención (`RECORD_DATA` o `CALL_CONTRACT`)
```json
{
  "route": "acme/expendedoras-centro/sp1",
  "event_id": "evt_01J9X8A1",
  "action": "RECORD_DATA",
  "subject": "slot-1-bebida",
  "value": "5.00",
  "unit": "BOB",
  "data": { "payment_source": "COIN_ACCEPTOR", "pulses": 5 },
  "nonce": 1042
}
```
- El Gateway valida firma/credencial, idempotencia `(route, event_id)`, Kill Switch y cuotas del plan.
- Responde **`202 ACCEPTED`** (o `200 OK` si ya existía en caché idempotente) en **< 50 ms** para no colgar el microcontrolador esperando confirmación RPC.
- Un **worker asíncrono** envía y confirma la transacción en **Arbitrum**, actualiza el estado a `TX_CONFIRMED` con `tx_hash` y despacha el Webhook firmado al backend del cliente.

### C. Orden Remota al Hardware (`CMD` → `ACK`)
1. El sistema del cliente (`POST /v1/devices/:id/commands` con su API Key) o una automatización on-chain crea una orden con `expires_at` corto (ej. 60s).
2. El Gateway envía `CMD` por `WSS` al `SP` conectado.
3. El chip verifica que no haya expirado, acciona el hardware (relé, actuador, bloqueo) y devuelve `ACK` (`OK` / `FAILED` / `EXPIRED`) firmado.

---

## 4. Reglas de Seguridad y Resiliencia en Campo

1. **Idempotencia estricta:** Llave única `(route, event_id)` en PostgreSQL. Si el chip pierde Wi-Fi justo antes de recibir la respuesta y reintenta 3 veces el mismo `event_id`, **solo se ejecuta 1 vez** en Arbitrum.
2. **Anti-Replay:** `boot_epoch` en memoria no volátil (`EEPROM`/`LittleFS`) + `nonce` creciente por dispositivo (o validación de firma sobre `challenge` de sesión).
3. **Buffer Offline (`Store-and-Forward`) en puente/ESP32:** Si cae Internet en campo, los eventos se guardan en cola local con su `event_id` original y se vacían en orden al reconectar.
4. **Protección de Gas (`Rate Limit` + `Kill Switch`):** Un chip en bucle infinito por falla eléctrica no puede drenar el `Fee Payer`; el Gateway corta el flujo por `SP` o `Server` antes de emitir transacciones a Arbitrum.
