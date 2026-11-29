# 05 · Stack Tecnológico, Infraestructura (Neon + Render) y Roadmap (`Electrorex v2`)

---

## 1. Stack Tecnológico Definitivo

| Capa | Tecnología | Justificación |
| :--- | :--- | :--- |
| **Smart Contracts** | **Solidity + Hardhat (`viem`) en Arbitrum** | Contratos EVM ligeros en **Arbitrum Sepolia** (pruebas) y **Arbitrum One** (prod) con layout compatible con Foundry (`contracts/src`). Creación de wallets `$0`, sin renta de cuentas, y compatibilidad futura directa con Base. |
| **Backend / Gateway** | **Node.js (TS) + Fastify + `@fastify/websocket` + `viem`** | Monolito modular en capas (`transport`, `modules`, `chain`, `infra`). `viem` aporta tipado estricto EIP-712, ABI encoding y menor peso que ethers v5. |
| **Frontend / Panel** | **Next.js 15 (App Router, TS) + Tailwind CSS v4** | UI institucional limpia, **100% responsive móvil-first** y panel principal ampliado con métricas exactas. |
| **Base de Datos** | **PostgreSQL en Neon (Postgres 17)** | Proyecto serverless gestionado con *branching* para migraciones limpias y sin expiración a los 30 días. |
| **SDKs Hardware** | **C++ (`ESP8266`/`ESP32`/`Arduino`), Python, TypeScript** | Desacoplados de la blockchain; hablan solo `HTTPS`/`WSS` con el Gateway. |

---

## 2. Infraestructura, Base de Datos y Dominios (Paso a Paso por Costo)

### A. Base de Datos: Neon Free → Neon Launch/Scale (No Render Postgres Free)
- **Por qué seguimos con Neon en la Etapa Inicial (`$0/mes`):**
  - El plan Free de Render Postgres caduca y suspende la base de datos a los 30 días; **Neon Free no expira por tiempo** y ofrece 1 GB + Postgres 17 (más que suficiente para decenas de miles de eventos iniciales).
- **Alineación obligatoria de región (Latencia):**
  - El proyecto actual de Neon vive en **`aws-us-east-1` (Virginia)**. Los servicios en Render deben desplegarse en **`virginia` (`us-east`)** (no `oregon`) para minimizar latencia Gateway ↔ PostgreSQL.
- **Cuándo subir de plan en Neon:**
  - Cuando haya tráfico 24/7 constante con clientes pagos y se necesite mayor cómputo mensual continuo y retención extendida de backups, se migra a Neon de pago (o a Render Postgres Starter si se prefiere tarifa plana).

### B. Servicios y Presupuesto en Render (`$0` → `$7/mes` → `$14+/mes`)
- **Problema del plan Free de Render en Web/Gateway:** Se duerme (*spin-down*) tras ~15 minutos de inactividad y corta los WebSockets (`WSS`) de los microcontroladores en calle.
- **Estrategia escalonada eficiente en costos:**
  1. **Desarrollo / Demo v2 (`$0/mes`):** Render Free (`virginia`) + Neon Free (`us-east-1`) para pruebas internas y en Arbitrum Sepolia.
  2. **Primeros Pilotos Reales (`$7/mes` total, NO `$14` ni `$21`):**
     - Opción recomendada A: **Un solo Web Service Starter (`$7/mes`)** llamado `electrorex` (o servir `apps/web` como Static Site `$0` + `apps/gateway` en **1 único servicio Starter `$7/mes`** donde corren API, WSS y worker juntos).
     - Así los microcontroladores mantienen `WSS` vivo 24/7 sin pagar doble servidor ni base de datos extra todavía.
  3. **Producción Escala:** Worker separado para indexación/webhooks + Neon de pago + RPC dedicado (Alchemy / QuickNode Arbitrum).

### C. Dominios Limpios (Evitar `electrorex-web.onrender.com` en Hardware)
- **Regla de oro IoT:** Nunca quemar un subdominio `.onrender.com` en microcontroladores instalados en calle; si cambias de nube tendrías que re-flashear físicamente cada placa.
- **Solución:**
  1. **Dominio propio (1 dominio, ej. `electrorex.io` o `electrorex.dev`):**
     - `electrorex.io` (o `app.electrorex.io`) → Web y Dashboard.
     - `api.electrorex.io` → Gateway REST y `wss://api.electrorex.io/v1/connect`.
  2. **Transición temporal antes de comprar dominio:** Renombrar los servicios en Render para evitar nombres largos/confusos (ej. `electrorex.onrender.com` para Web y `api-electrorex.onrender.com` para Gateway, o unificado en `electrorex.onrender.com`).

---

## 3. Higiene del Repositorio GitHub y Estrategia Open Source

- **Respaldo histórico:** El MVP original de Solana permanece preservado localmente en la rama `archive/solana-mvp`.
- **Repositorio limpio:**
  - Prohibido subir secretos, llaves privadas, API keys de Render/Neon/RPC o archivos compilados (`dist/`, `.next/`, `out/`, `cache/`).
  - Todo `.env.example` documenta únicamente variables sin valores reales.
- **Sostenibilidad Open Source y Lanzamiento Inicial (Testnet + Donaciones):**
  - **Etapa actual (100% Arbitrum Sepolia Testnet):** Plataforma gratuita (`$0` para desarrolladores y hardware) sobre `ElectrorexRegistry` (`0xd5acc458ebce052339491ef8f4c86e41897a02e0`) para pruebas reales con placas físicas.
  - **Financiamiento comunitario transparente:** Antes de habilitar planes SaaS pagos en **Arbitrum One (Mainnet)**, la infraestructura mínima (`$7/mes` Render Starter para WebSockets 24/7 + reserva inicial de gas ETH del Relayer) se sostiene mediante **donaciones comunitarias** a la wallet pública EVM `0xD2F6a66422f148B1a48408276D05DDDa603AaCFB` (red recomendada: **Arbitrum One** — `ETH`, `USDC`, `USDT`).

---

## 4. Roadmap de Construcción v2 (Limpio desde Cero)

1. **Fase 0 · Documentación Maestra v2 *(En curso)*:** Actualizar `docs/01..07` y `AGENTS.md` a Arbitrum, arquitectura modular, Neon/Render y UI móvil-first.
2. **Fase 1 · Limpieza + Contratos Arbitrum (`contracts/`):** Archivar código Solana obsoleto en `main`, inicializar `contracts/` (Hardhat + `viem`, layout `src/` compatible con Foundry), implementar `ElectrorexRegistry.sol` + tests unitarios EVM y desplegar en **Arbitrum Sepolia**.
3. **Fase 2 · Gateway Modular en Capas (`apps/gateway`):** Reescribir el backend limpio (`transport/`, `modules/`, `chain/arbitrum`, `infra/`) con cola asíncrona (`202 ACCEPTED` → worker RPC), soporte `RECORD_DATA` + `CALL_CONTRACT` + `CMD/ACK`, y migraciones limpias en Neon.
4. **Fase 3 · UI Mobile-First + Panel Ampliado + Nuevas Imágenes (`apps/web`):** Corregir desbordes en celular, ampliar el panel principal con métricas reales precisas, renovar copy e imágenes 3D coherentes.
5. **Fase 4 · SDKs Actualizados + Pilotos Reales:** Adaptar `sdk-arduino`, `sdk-python` y `sdk-ts` al protocolo v2 (`ECDSA` opcional en `ESP32` + `HMAC` en `ESP8266`), probar contra hardware real y desplegar con dominio limpio en Render (`virginia`) + Neon.
