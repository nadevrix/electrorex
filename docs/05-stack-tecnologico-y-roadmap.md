# 05 · Stack Tecnológico, Monorepo y Roadmap (`Electrorex`)

## 1. Stack Tecnológico Definitivo

| Capa | Tecnología Elegida | Justificación Técnica y de Hackathon |
| :--- | :--- | :--- |
| **Smart Contract** | **Rust + Anchor en Solana Devnet** | Programa único en Rust desplegado en Devnet (`27ujw8mnSokksbNTHzNpViYdNw4BzFyS6zzzrT4D1mNv`). Registra cada **Microcontrolador (`SP`)** con su propia `device_wallet` y firma sus eventos libres (`emit!`). *(Los microcontroladores nunca ejecutan Rust).* |
| **Hardware Gateway** | **Node.js (TypeScript) + Fastify + `@fastify/websocket`** | Desplegable en **Render** (`WSS` sobre puerto 443). Valida `Server Key` + ruta de `SP` (o `Device Secret`), aísla API Keys y Webhooks por Servidor, y firma cada evento en Solana usando la **`device_wallet` única de ese `SP`** patrocinada con Fee Payer. |
| **Dashboard + API** | **Next.js (App Router, TS) + Tailwind CSS** | Interfaz institucional minimalista (`#F3F4F2` + superficies blancas limpias). `Servidores` aislados por cliente → `Microcontroladores (con wallet Solana única y retiros SOL)`, `API Keys`, `Webhooks`, `Eventos RPC` y selector de librerías por placa. |
| **Base de Datos** | **PostgreSQL (`pg` / Render Postgres)** | Almacena usuarios (`username` + `password_hash`), servidores con su clave de servidor, `api_keys` y `webhooks` ligados a `server_id`, microcontroladores (`SP`) e historial indexado con moneda libre (`Bs`, `USD`, `SOL`, etc.). |
| **Librerías / SDKs** | **C++ (`ESP8266`/`ESP32`), Python (`Raspberry Pi`/Linux), Node (`@electrorex/sdk` + `s1-bridge`)** | Selector de plataforma con librerías reales descargables en `.zip` y snippets pre-rellenados. |
| **Indexador / Pagos UX** | **Solana Devnet RPC (`@coral-xyz/anchor`, `@solana/web3.js`)** | Confirma firmas on-chain de cada `device_wallet` y habilita polling / comandos WebSocket en tiempo real para accionar hardware físico. |

---

## 2. Estructura del Monorepo

```text
.
├── AGENTS.md                         # Mapa rápido y reglas para humanos/IA
├── LICENSE                           # Licencia MIT Open-Source
├── README.md                         # Portada en inglés, direcciones Devnet y setup
├── render.yaml                       # Blueprint Render (PostgreSQL + Gateway + Web)
├── docs/                             # Documentación técnica viva (fuente de verdad)
├── programs/
│   └── electrorex/                   # Smart Contract Rust (Anchor) + IDL
├── apps/
│   ├── gateway/                      # Servidor Fastify + WS + KMS AES-256-GCM + Fee Payer
│   └── web/                          # Dashboard Next.js 15 institucional + Proxy /v1
├── packages/
│   ├── sdk-ts/                       # SDK TypeScript para desarrolladores (Query + Webhooks)
│   ├── sdk-python/                   # SDK Python + puente USB-Serial para Raspberry Pi / Linux
│   ├── sdk-arduino/                  # Librería Arduino IDE / PlatformIO (ESP8266/ESP32/Serial)
│   └── s1-bridge/                    # Puente Node.js USB-Serial -> WebSocket
├── scripts/
│   ├── e2e-test.mjs                  # Suite E2E multi-tenant + Devnet RPC
│   └── start-dev.sh                  # Arranque local Gateway (:4000) + Web (:3000)
└── supabase/
    └── migrations/                   # Esquema PostgreSQL completo
```

---

## 3. Plan de Fases para el Hackathon (`Best App Overall on Solana`)

### Estrategia de Ejecución (Pragmática en 2 Etapas)
> **Principio rector:** Primero que **funcione al 100% en pantalla** (APIs reales, transacciones reales en Solana Devnet, `ESP8266` conectando y ejecutando). **Después**, antes de publicar el repo final en GitHub para revisión de código, endurecer errores críticos, seguridad de producción y tests.

### Etapa 1 · MVP 100% Funcional en Pantalla (Prioridad Inmediata)
1. **Fase 0 · Documentación y Marca *(Completada)*:** Docs `01..07`, logo recortado sin fondo (`docs/assets/`) y plan de assets visuales institucionales.
2. **Fase 1 · Smart Contract Anchor Mínimo (`programs/electrorex`):**
   - Contrato limpio en Rust (Anchor) desplegado en **Solana Devnet** con: `register_device`, `upsert_item`, `sign_device_event`, `execute_payment` (SOL + USDC-Devnet) y `withdraw`.
   - Prioridad: que firme, facture y emita eventos reales visibles en **Solana Explorer** sin lógica excesiva.
3. **Fase 2 · APIs + Gateway WSS (`apps/gateway`):**
   - Endpoints REST (`/v1`) + WebSocket (`WSS` para Render) + generación de wallets + firma Fee Payer + generación de transacciones Solana Devnet + Webhooks funcionando 100%.
4. **Fase 3 · Dashboard + Selector SDK (`apps/web`, `packages/sdk-arduino`):**
   - UI clara institucional (`#F3F4F2` + paleta verde del logo) con descarga real de `.zip` (`ESP8266`, `ESP32`, `Raspberry Pi Python`, `Linux Node.js`) y snippets pre-rellenados.
   - Flujo completo visible en pantalla: firmar evento o pagar ítem → ver transacción Devnet confirmada → ver pulso/evento en el **`ESP8266` real** + retiro SOL.

### Etapa 2 · Endurecimiento de Producción y Entrega Final *(Completada para GitHub + Render)*
5. **Fase 4 · Seguridad, Edge Cases y Auditoría de Código:**
   - Anti-replay `boot_epoch` en EEPROM/Flash, cifrado KMS `AES-256-GCM`, comparación de secretos en tiempo constante, separación estricta JWT dueño vs API Keys en retiros, pruebas Rust (`cargo test`) + suite E2E contra Solana Devnet (`scripts/e2e-test.mjs`).
6. **Fase 5 · Despliegue Público + Video Demo (`< 3 min`):**
   - Program ID de Devnet publicado en `README.md`, repositorio público limpio en GitHub con licencia MIT e instrucciones reproducibles, blueprint `render.yaml` listo para despliegue en la nube y video `< 3 min` con hardware físico.

---

## 4. Requisitos Oficiales del Track (Checklist de Verificación)

- **Track:** *Best App Overall on Solana* (`5,000 USDC` total: 1st `2,500`, 2nd `1,500`, 3rd `1,000`).
- **Obligatorios:**
  - Nombre del proyecto (`Electrorex`) y descripción corta.
  - Programa único en Rust (Anchor) desplegado al menos en **Solana Devnet**.
  - Direcciones del contrato desplegado mencionadas en el `README.md`.
  - Repositorio público en GitHub (`README.md` + instrucciones de setup).
  - Video demo (`< 3 min`) + enlace de **Live Demo**.
- **Bonus points:**
  - Código único que demuestre uso consistente y considerable de librerías y SDKs de Solana (`anchor-lang`, `anchor-spl`, `@coral-xyz/anchor`, `@solana/web3.js`, `@solana/spl-token`, `bs58`).

---

## 5. Registro de Decisiones Cerradas

1. **Nombre oficial:** **Electrorex** *(confirmado)*.
2. **Blockchain y lenguaje:** Smart Contract en **Rust (Anchor)** sobre **Solana Devnet**; microcontroladores en **C/C++ (Arduino IDE)** y servidores locales en **Python / Node.js** *(confirmado)*.
3. **Wallet por Microcontrolador y Moneda Libre:** La Public Key Solana (`device_wallet`) y PDA pertenecen a cada **Microcontrolador (`SP`)** para que cada chip firme y reciba fondos como entidad única en RPC. Los eventos admiten montos y monedas libres (ej. `"CocaCola"`, `"2"`, `"Bs"`), con bóveda y retiros nativos en **SOL** *(sin activar ATAs de USDC en MVP — confirmado)*.
4. **Aislamiento Multi-Tenant B2B por Servidor:** **API Keys**, **Webhooks**, **`Server Key`** y **Eventos RPC** viven aislados **por Servidor (= Cliente)**; los `SP` de un cliente pueden compartir la `Server Key` enviando su identificador único de `SP` para firmar con su wallet individual *(confirmado)*.
5. **Selector Real de Librerías:** Descargas `.zip` y snippets pre-rellenados por entorno (**ESP8266**, **ESP32**, **Raspberry Pi Python**, **Servidor Linux Node.js**) *(confirmado)*.
6. **Identidad visual:** Estilo institucional claro (`#F3F4F2`, `#FFFFFF`), sin botones de simulación, sin `Select Wallet`, slug autogenerado y límite diario manual opcional desactivado por defecto *(confirmado)*.
