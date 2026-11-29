# 04 · Plataforma, APIs por Servidor y SDKs (`Electrorex v2`)

---

## 1. Arquitectura de Software: Monorepo + Monolito Modular en Capas

**Decisión arquitectónica:** Electrorex se mantiene como **Monorepo (`pnpm workspaces`)** y el backend (`apps/gateway`) sigue un diseño de **Monolito Modular en Capas**, evitando microservicios distribuidos que multiplicarían costos en Render y latencia de red.

### Capas del Backend (`apps/gateway/src/`)
1. **`transport/` (REST + WebSocket + Auth):**
   - Rutas HTTP `/v1/*` y túnel `WSS /v1/connect`.
   - Validación de sesiones JWT (dueño del panel), API Keys (`erx_live_...`, aisladas por Servidor), `Server Key` (`srv_live_...`) y firmas `HMAC` / `ECDSA`.
2. **`modules/` (Casos de Uso por Dominio):**
   - `auth`, `servers`, `devices`, `events`, `intents` (llamadas a contratos), `commands` (`CMD/ACK`), `webhooks` y `sdks`.
   - Aquí viven la idempotencia, las cuotas del plan, el Kill Switch y la lógica multi-tenant.
3. **`chain/` (Adaptador EVM Aislado — Arbitrum):**
   - Cliente `viem`, gestión de `Arbitrum Sepolia` / `Arbitrum One`, cifrado KMS/AES-256-GCM de llaves custodiadas, firma `EIP-712` y envío al Relayer/Paymaster.
   - Aislado detrás de una interfaz `ChainAdapter` para que sumar otra red EVM (como Base) sea pura configuración.
4. **`infra/` (PostgreSQL Neon + Workers):**
   - Repositorios SQL, migraciones idempotentes y workers en segundo plano para confirmar transacciones en Arbitrum y despachar Webhooks con reintentos exponenciales sin bloquear al hardware.

---

## 2. Panel Principal Ampliado y Experiencia Multi-Tenant (`apps/web`)

1. **Vista Global del Panel (`/dashboard`):**
   - Resumen preciso en tiempo real: **Servidores activos**, **Microcontroladores (`SP`) totales y `Online`**, **Transacciones confirmadas en Arbitrum**, **Contratos enlazados** y **Red activa** (`Arbitrum Sepolia` / `Arbitrum One`).
   - Feed global reciente con acceso directo al detalle del Servidor o transacción en Arbiscan, más indicador claro de cuota/plan.
2. **Dentro de cada Servidor (`/dashboard/servers/[slug]`):**
   - **Red y `Server Key`:** Credencial compartible de flota y selector de red Arbitrum del proyecto.
   - **Microcontroladores (`SP`):** Alta rápida (`$0` de gas) que genera la dirección EVM `0x...` única del chip, estado `ONLINE/OFFLINE` y Kill Switch.
   - **Contratos Vinculados:** Registro de contratos propios del cliente en Arbitrum (dirección + ABI/funciones autorizadas) para usar `CALL_CONTRACT` desde los `SP`.
   - **Eventos Arbitrum:** Tabla filtrable por `SP` con hash de transacción real, bloque/estado (`QUEUED`, `TX_CONFIRMED`, `FAILED`) y enlace a Arbiscan.
   - **API Keys y Webhooks aislados:** Un cliente nunca ve ni consulta datos de otro Servidor.
   - **Librerías y SDKs:** Generador de `.zip` y snippets pre-rellenados por placa (`ESP8266`, `ESP32`, `Arduino Serial`, `Raspberry Pi Python`, `Node.js/TS`).

---

## 3. Endpoints Base (`/v1`)

| Endpoint | Credencial | Función |
| :--- | :--- | :--- |
| `POST /v1/auth/register` · `/login` | Pública | Autenticación de desarrolladores/empresas en PostgreSQL. |
| `GET /v1/overview` | JWT | Métricas globales precisas del panel principal y red Arbitrum. |
| `GET/POST /v1/servers` | JWT o API Key (aislado) | Lista o crea un Servidor (`$0` gas). |
| `POST /v1/servers/:slug/devices` | JWT o API Key del servidor | Crea un `SP` con su wallet EVM `0x...` única. |
| `GET/POST/DELETE /v1/servers/:slug/contracts` | JWT | Registra contratos de Arbitrum del cliente para `CALL_CONTRACT`. |
| `GET/POST/DELETE /v1/servers/:slug/api-keys` | JWT | Gestiona llaves REST `erx_live_...` del Servidor. |
| `GET/POST/DELETE /v1/servers/:slug/webhooks` | JWT o API Key del servidor | Configura Webhooks HMAC-SHA256 del Servidor. |
| `GET /v1/servers/:slug/events` | JWT o API Key del servidor | Lista eventos y hashes de Arbitrum (filtrable por `?device=sp1`). |
| `POST /v1/hw/events` / `WS /v1/connect` | `Server Key` + `route`, o `Device Secret` | Recibe datos o intenciones de contrato desde hardware (`202 ACCEPTED` rápido). |
| `POST /v1/devices/:id/commands` | JWT o API Key del servidor | Encola orden `CMD` hacia el hardware (`TTL` corto) y espera `ACK`. |
| `POST /v1/devices/:id/kill` · `/policy` | JWT o API Key del servidor | Kill Switch y políticas de seguridad del `SP`. |

---

## 4. SDKs Oficiales (Open Source)

Los SDKs de cliente permanecen limpios y listos para el técnico electrónico sin exponer detalles de blockchain:
- **`packages/sdk-arduino`:** Librería C++ (`ESP8266`, `ESP32`, `Arduino Serial`) con envío de eventos, recepción `CMD → ACK` y `boot_epoch` en Flash/EEPROM.
- **`packages/sdk-python`:** Cliente cero-dependencias + puente USB-Serial para `Raspberry Pi` / Linux.
- **`packages/sdk-ts` + `packages/s1-bridge`:** Cliente REST para apps web del cliente, verificación HMAC de Webhooks y puente Serial/WebSocket en Node.js.
