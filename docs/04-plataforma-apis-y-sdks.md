# 04 · Plataforma Electrorex, APIs Aisladas por Servidor y Selector de Librerías

---

## 1. Modelo de Producto B2B Multi-Tenant

1. **Registro e Inicio de Sesión (`/register`, `/login`):** Cuenta persistida en **PostgreSQL** (`username` + `password` con `scrypt`). Sin credenciales hardcodeadas ni botones de simulación ficticia.
2. **Crear Servidor = Contenedor de Cliente (`/dashboard`):**
   - Pide **solo Nombre** (slug normalizado automáticamente, editable en *Opciones avanzadas*), costo `0 SOL`.
   - Genera su **`Server Key`** (`srv_live_...`) y su espacio aislado para microcontroladores, API Keys, Webhooks y Eventos RPC.
3. **Dentro de cada Servidor (`/dashboard/servers/[slug]`):**
   - **Microcontroladores (`SP`):** Alta rápida pidiendo **solo Nombre** y placa; **genera automáticamente la `device_wallet` (Public Key Solana) única y PDA en Devnet para ese chip**.
   - **Librerías y Código:** Selector interactivo por hardware/transporte:
     1. **`ESP8266` (Wi-Fi directo · Arduino IDE `.zip`)**
     2. **`ESP32` (Wi-Fi directo · Arduino IDE `.zip`)**
     3. **`Arduino / ESP por Cable USB-Serial`** (`rex.beginSerial(...)` hacia puente local)
     4. **`Raspberry Pi / Servidor Linux (Python)`** → Descarga `/v1/sdk/raspberry-python.zip` (`electrorex.py` + `raspberry_bridge_usb.py`)
     5. **`Servidor Linux (Node.js)`** → Descarga `/v1/sdk/linux-node.zip` (`@electrorex/sdk` + puente Serial + Webhooks HMAC)
     - Todos soportan enviar **cualquier producto/moneda libre** (`"CocaCola"`, `"2"`, `"Bs"`) autenticándose con la `Server Key` + ruta de ese `SP` (compartible en toda la flota del cliente) o con el `Device Secret` individual de ese `SP`.
   - **Eventos RPC del Servidor:** Muestra los eventos firmados en este Servidor con su **`SP`**, **`device_wallet` única**, **concepto/monto/moneda** y enlace **Solana Explorer** (filtrable por `SP`).
   - **API Keys y Webhooks del Servidor:** Aislados al `server_id`; una llave del Cliente A nunca lee ni altera datos del Cliente B.
4. **Dentro de cada Microcontrolador (`/dashboard/devices/[id]`):**
   - Muestra destacada su **Public Key Solana única**, **Bóveda SOL y Retiro hacia wallet externa**, `Device Secret`, código pre-rellenado para ese `SP`, **Kill Switch**, toggle opcional de **Límite diario manual** (desactivado por defecto) e historial RPC exclusivo de ese chip.

---

## 2. APIs y Enrutamiento por `SP` (`/v1`)

| Endpoint | Autenticación | Propósito |
| :--- | :--- | :--- |
| `POST /v1/auth/register` · `/login` | Pública | Registro y login en PostgreSQL. |
| `GET/POST /v1/servers` | JWT (Dueño) o API Key (solo su servidor) | Lista o crea un Servidor (`0 SOL`). |
| `POST /v1/servers/:serverSlug/devices` | JWT o API Key del mismo servidor | Crea un `SP` con su `device_wallet` única y PDA en Solana Devnet. |
| `GET/POST/DELETE /v1/servers/:serverSlug/api-keys` | JWT (Dueño) | API Keys exclusivas de ese Servidor (`erx_live_...`). |
| `GET/POST/DELETE /v1/servers/:serverSlug/webhooks` | JWT o API Key del mismo servidor | Webhooks exclusivos de ese Servidor. |
| `GET /v1/servers/:serverSlug/events` | JWT o API Key del mismo servidor | Eventos RPC del Servidor (filtrable por `?device=sp1`). |
| `POST /v1/hw/events` / `WS /v1/connect` | `Server Key` (`srv_live_...`) + ruta `SP`, o `Device Secret` (`sec_live_...`) | Hardware directo o puente RPi/Linux firma en Solana usando la **`device_wallet` exacta del `SP`**. |
| `POST /v1/devices/:deviceId/withdraw` | JWT (Dueño) | Retira SOL nativo desde la wallet/bóveda de ese `SP` hacia wallet destino. |
| `POST /v1/devices/:deviceId/policy` · `/kill` | JWT o API Key del mismo servidor | Límite diario manual opcional y Kill Switch del `SP`. |
