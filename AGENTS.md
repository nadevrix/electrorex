# AGENTS.md — Guía Operativa y Contexto de Electrorex

> **Propósito de este archivo:** Servir como índice de arranque rápido tanto para el equipo humano como para asistentes de IA. Cuando el sistema crezca o haya dudas de arquitectura, **lee primero la documentación en `docs/` antes de modificar código**.

## 1. Resumen en 60 Segundos

**Electrorex** es una plataforma de **WaaS (Wallet-as-a-Service), Facturación Web3 y Automatización para Microcontroladores sobre Solana** diseñada para electrónica física (`ESP8266`, `ESP32`, `Arduino`, `STM32/ARM`).

- **Qué es realmente:** Un sistema agnóstico de identidad, facturación y firma Web3 en Solana Devnet/Mainnet pensado para empresas que desarrollan software + electrónica física para múltiples clientes. Cada **Servidor** representa un cliente/proyecto (ej. `cafeteria-centro`), aísla sus **API Keys** (`erx_live_...`), **Webhooks**, **Eventos RPC** y **Server Key** (`srv_live_...`), y agrupa N microcontroladores (`SP1`, `SP2`...). **Cada microcontrolador (`SP`) tiene su propia Wallet / Public Key Solana (`device_wallet`) y cuenta PDA en Devnet** para firmar como entidad única en el RPC. El hardware o puente envía cualquier concepto y moneda libre (ej. `"CocaCola" · 2 "Bs"`, `"vaca-042" · 38.5 "°C"`), sin depender de USDC ni activar tokens SPL innecesarios.
- **Dónde vive Rust vs C++/Python/Node:**
  - **Rust (Anchor):** Únicamente en el **Smart Contract (Programa en Solana Devnet)**.
  - **C/C++ (`ESP8266` / `ESP32` / `Arduino` en Arduino IDE) o Python/Node (`Raspberry Pi` / Linux):** En el hardware o servidor local del cliente. El técnico electrónico nunca programa en Rust.
- **Wallet por Microcontrolador, Aislamiento por Servidor:** Cada **Servidor** (`cafeteria-centro`) aísla las **API Keys**, **Webhooks** y **`Server Key`** de ese cliente; dentro del Servidor, **cada Microcontrolador (`sp1`, `sp2`) posee su propia `device_wallet` (Public Key Solana)** para que en el Explorer/RPC cada chip firme por separado (`sp1` → `"Pepsi"`, `sp2` → `"CocaCola"`).
- **Dos transportes físicos sobre la misma API:** Los chips con Wi-Fi (`ESP8266`/`ESP32`) pueden conectarse directo con la `Server Key` + ruta `<org>/<server>/<sp>` (o su `Device Secret`), y los chips por cable USB/Serial pasan por un puente local (`Raspberry Pi`/`Linux`) usando `Server Key` + identificador de cada `SP`; en ambos casos Electrorex resuelve y firma con la **`device_wallet` exacta de ese `SP`**.
- **Estética de UI:** Minimalismo institucional claro (`#F3F4F2` + superficies blancas casi sin bordes) usando los colores verdes del logo oficial **Electrorex** (`#2CA866` / `#19724F`) y logo recortado sin fondo (`docs/assets/`).
- **Estrategia de construcción:** Primero **MVP 100% funcional en pantalla** con selector real de librerías descargables (`ESP8266`, `ESP32`, `Raspberry Pi Python`, `Linux Node.js`) + PostgreSQL + APIs aisladas por servidor + transacciones reales en Solana Devnet; luego endurecimiento de producción, planes/límites de costo y publicación en GitHub.

## 2. Reglas de Documentación (Obligatorias)

1. **Documentación primero:** No se implementa un módulo nuevo ni se cambia un esquema/protocolo sin actualizar antes el documento correspondiente en `docs/`.
2. **Fuente única de verdad:** Si código y documentación divergen, la discrepancia debe resolverse de inmediato actualizando el doc o corrigiendo el código.
3. **Mantener las decisiones trazables:** Toda decisión técnica tomada o pendiente se registra en `docs/05-stack-tecnologico-y-roadmap.md`.

## 3. Mapa de Documentación (Ir al Grano)

| Si necesitas entender o tocar... | Lee este archivo |
| :--- | :--- |
| Visión, facturación Web3 genérica, jerarquía `usuario/S1/P1` y flujos | [docs/01-vision-y-arquitectura.md](./docs/01-vision-y-arquitectura.md) |
| Protocolo WSS/datos, `ESP8266` + servidor `S1`, Render y seguridad | [docs/02-protocolo-hardware-y-seguridad.md](./docs/02-protocolo-hardware-y-seguridad.md) |
| Smart Contract Anchor (Rust) en Devnet, RPC, Fee Payer, bóvedas y retiros | [docs/03-solana-program-y-custodia.md](./docs/03-solana-program-y-custodia.md) |
| Dashboard, APIs REST, Webhooks y SDKs (Arduino/Python/TS) | [docs/04-plataforma-apis-y-sdks.md](./docs/04-plataforma-apis-y-sdks.md) |
| Stack tecnológico definitivo, monorepo y criterios del Hackathon Solana | [docs/05-stack-tecnologico-y-roadmap.md](./docs/05-stack-tecnologico-y-roadmap.md) |
| Glosario de términos del sistema | [docs/06-glosario.md](./docs/06-glosario.md) |
| Identidad visual, paleta verde selva, logo Electrorex y diseño UI minimalista | [docs/07-identidad-visual-y-ux.md](./docs/07-identidad-visual-y-ux.md) |

## 4. Invariantes del Sistema (No Romper Nunca)

1. **Un Servidor = Un Cliente (APIs y Webhooks aislados) · Un Microcontrolador (`SP`) = Una Wallet Solana (`device_wallet`):** Todo Servidor aísla sus API Keys (`erx_live_...`), Webhooks y Server Key; dentro de él, cada microcontrolador (`SP`) posee su propia `device_wallet` única en Solana RPC/Explorer.
2. **Hardware a 0 SOL:** Ningún microcontrolador necesita saldo SOL inicial para firmar eventos; la plataforma patrocina el gas (`Fee Payer`) y agregar un Servidor cuesta `0 SOL` en blockchain.
3. **Separación de retiro vs operación:** Los dispositivos y APIs firman eventos y reciben fondos SOL en la bóveda de cada `SP`, pero solo el dueño autenticado puede autorizar retiros hacia una wallet destino.
4. **Cero fricción para el técnico electrónico:** Los SDKs descargables (`ESP8266`, `ESP32`, `Arduino Serial`, `Raspberry Pi Python`, `Linux Node.js`) permiten conectar con `Server Key` + ruta de cada `SP` (o `Device Secret`) y enviar conceptos y monedas libres (ej. `"CocaCola"`, `2`, `"Bs"`).
5. **Tolerancia a offline y no-doble-ejecución:** Los comandos físicos tienen TTL corto e idempotencia estricta (`event_id` / `order_id`), y el límite diario por chip viene desactivado por defecto para habilitarlo manualmente luego.
6. **Seguridad adaptada al silicio:** Para `ESP8266`/`ESP32` y despliegue estándar en Render usar `HTTPS/WSS` (TLS) + `HMAC-SHA256` + `boot_epoch` anti-replay; dejar `mTLS` como opción avanzada sobre TCP/TLS passthrough.
