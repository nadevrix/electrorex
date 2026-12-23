# 04 · Backend y SDK por dentro

La referencia de la API está en [04-platform-api.md](./04-platform-api.md).

## 1. Un repositorio, un backend en capas

`apps/gateway/src/` es una sola aplicación, dividida en capas. Cada una solo usa las de abajo:

| Capa | Qué hay |
| :--- | :--- |
| `transport/` | Rutas REST, WebSocket, sesiones, API keys y firmas de las placas |
| `modules/` | Las reglas: `wallet` (pagar, llamar, leer, firmar), `eventProcessor` (cola e idempotencia), `commands`, `webhookDispatcher`, `txWorker` |
| `machine/` | Una máquina como datos: piezas y reglas. De ahí salen los cables y el programa de cada placa |
| `assistant/` | Rex: qué se le dice al modelo, qué puede proponer y en qué idioma contesta |
| `edge/` | Lo que atiende los pedidos en Cloudflare, en lugar de Fastify |
| `chain/` | Todo lo de Arbitrum: llaves, firmas y transacciones, detrás de `ChainAdapter` |
| `infra/` | PostgreSQL, migraciones y cifrado |

Una acción entra por `transport`, `modules/wallet` la revisa y la deja en la cola, y `txWorker` la envía y espera su confirmación. Si el servidor se reinicia, la cola sigue donde estaba.

## 2. SDK

| Paquete | Para | Lo principal |
| :--- | :--- | :--- |
| `sdk-arduino` | ESP32, ESP8266 y cualquier Arduino, con un módulo Wi-Fi o por USB | `ElectrorexDevice`, `ElectrorexSerial`, `board.wallet` |
| `sdk-python` | Raspberry Pi y Linux, y un puente USB | `ElectrorexDevice`, `board.wallet` |
| `sdk-ts` | Servidores y páginas del cliente | `ElectrorexClient`, `DeviceWallet`, `verifyWebhookSignature` |
| `bridge-node` | Puente USB con varias placas a la vez | Línea de comandos |

Reglas de todos:

- Una línea por acción, con los mismos nombres en cada lenguaje.
- Montos como texto (`"0.01"`): los decimales de un microcontrolador pierden precisión.
- El motivo de un error siempre se puede leer (`error()` en C++, excepción en Python y TypeScript).
- La placa no conoce la red, ni el gas, ni la llave de su wallet.

Se descargan ya empaquetados desde el panel (`/v1/sdk/*.zip`).
