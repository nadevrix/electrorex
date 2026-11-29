# AGENTS.md — Guía Operativa y Contexto de Electrorex (v2 · Arbitrum)

> **Propósito de este archivo:** Servir como índice de arranque rápido tanto para el equipo humano como para asistentes de IA. Cuando el sistema crezca o haya dudas de arquitectura, **lee primero la documentación en `docs/` antes de modificar código**.

## 1. Resumen en 60 Segundos

**Electrorex** es una plataforma Open Source de **WaaS (Wallet-as-a-Service), Datos Inmutables y Ejecución de Smart Contracts en Arbitrum** diseñada para microcontroladores y electrónica física (`ESP8266`, `ESP32`, `Arduino`, `Raspberry Pi`).

- **Qué es:** Un puente agnóstico que dota a cada microcontrolador físico (`SP`) de **su propia Wallet EVM (`0x...`) en Arbitrum (`$0.00` crear y mantener)** para que un chip liviano pueda descentralizar eventos físicos (`RECORD_DATA`), ejecutar funciones en contratos propios del cliente (`CALL_CONTRACT`) y recibir órdenes remotas (`CMD → ACK`), operando con **`0 ETH`** en la placa.
- **Dónde vive Solidity vs C++/Python/Node:**
  - **Solidity (Hardhat / Foundry-compatible):** Únicamente en los contratos desplegados en **Arbitrum Sepolia / Arbitrum One** (`contracts/`).
  - **C/C++ (`ESP8266`/`ESP32`/`Arduino`) o Python/Node (`Raspberry Pi`/Linux):** En el hardware o puente local del cliente. El técnico electrónico nunca programa Solidity ni maneja RPCs.
- **Wallet por Microcontrolador, Aislamiento por Servidor:** Cada **Servidor** representa un cliente/proyecto (ej. `maquinas-norte`), aísla **API Keys** (`erx_live_...`), **Webhooks**, **Contratos vinculados** y **`Server Key`** (`srv_live_...`); dentro del Servidor, **cada `SP` (`sp1`, `sp2`) posee su propia `deviceWallet` EVM (`0x...`)**.
- **Arquitectura e Infraestructura:** Monorepo (`pnpm workspaces`), backend **Monolito Modular en Capas** (`apps/gateway`: `transport` → `modules` → `chain/arbitrum` → `infra`), frontend **Next.js mobile-first** (`apps/web`), base de datos **PostgreSQL en Neon (`aws-us-east-1`)** y despliegue en **Render (`virginia`)** con dominios limpios.
- **Estado de migración:** El MVP histórico de Solana quedó preservado localmente en la rama `archive/solana-mvp`. Las especificaciones de v2 en `docs/` guían la reconstrucción limpia sobre Arbitrum.

## 2. Reglas de Documentación e Higiene (Obligatorias)

1. **Documentación primero:** No se implementa un módulo nuevo ni se cambia un esquema/protocolo sin actualizar antes el documento correspondiente en `docs/`.
2. **Fuente única de verdad:** Si código y documentación divergen, la discrepancia debe resolverse de inmediato actualizando el doc o corrigiendo el código.
3. **GitHub limpio y cero secretos:** Nunca subir llaves privadas, API keys (Render, Neon, RPCs), credenciales o archivos de build (`dist/`, `.next/`, `out/`).
4. **Mobile-first y precisión de datos:** Toda vista en `apps/web` debe ser responsive desde `360px` (sin desbordes horizontales por llaves o hashes largos) y mostrar únicamente datos reales consistentes con el backend.

## 3. Mapa de Documentación (Ir al Grano)

| Si necesitas entender o tocar... | Lee este archivo |
| :--- | :--- |
| Visión v2, jerarquía `Org/Server/SP`, capacidades y casos de uso | [docs/01-vision-y-arquitectura.md](./docs/01-vision-y-arquitectura.md) |
| Protocolo `HTTPS`/`WSS`, Nivel 1 (`HMAC`) vs Nivel 2 (`ECDSA`), `CMD/ACK` | [docs/02-protocolo-hardware-y-seguridad.md](./docs/02-protocolo-hardware-y-seguridad.md) |
| Contratos Solidity en Arbitrum, roles de custodia y Relayer `0 ETH` | [docs/03-arbitrum-contratos-y-custodia.md](./docs/03-arbitrum-contratos-y-custodia.md) |
| Monolito modular en capas, APIs REST, Panel ampliado y SDKs | [docs/04-plataforma-apis-y-sdks.md](./docs/04-plataforma-apis-y-sdks.md) |
| Stack definitivo, Neon + Render (`virginia`), dominios y Roadmap v2 | [docs/05-stack-tecnologico-y-roadmap.md](./docs/05-stack-tecnologico-y-roadmap.md) |
| Glosario de términos del sistema | [docs/06-glosario.md](./docs/06-glosario.md) |
| Identidad visual, correcciones móvil, panel ampliado y plan de assets | [docs/07-identidad-visual-y-ux.md](./docs/07-identidad-visual-y-ux.md) |

## 4. Invariantes del Sistema (No Romper Nunca)

1. **1 Servidor = 1 Cliente aislado · 1 `SP` = 1 Wallet EVM (`0x...`) única:** Todo Servidor aísla sus API Keys, Webhooks, Contratos y Server Key; dentro de él, cada `SP` firma y actúa en Arbitrum con su dirección `0x...` propia.
2. **Hardware a `0 ETH`:** Ningún microcontrolador necesita saldo ETH para operar; el Relayer / Paymaster gestiona el gas bajo cuotas y límites anti-abuso.
3. **Separación de custodia (`Owner` vs `Device` vs `Relayer`):** El `SP` registra datos y ejecuta llamadas autorizadas, pero solo el `Owner` controla permisos, `whitelist` de contratos y retiros.
4. **Cero fricción para el técnico electrónico:** Los SDKs (`ESP8266`, `ESP32`, `Arduino Serial`, `Python`, `Node.js`) conectan con `Server Key` + ruta de cada `SP` (o `Device Secret`) sin librerías pesadas en chips chicos.
5. **Tolerancia a fallos físicos e idempotencia estricta:** Llave `(route, event_id)`, respuesta rápida `202 ACCEPTED` con confirmación asíncrona en Arbitrum, TTL en comandos `CMD` y `boot_epoch` anti-replay.
