# 07 · Identidad Visual, UI Institucional y Plan de Assets (`Electrorex`)

Este documento define la estética oficial de **Electrorex**, basada en el minimalismo editorial institucional adaptado 100% a la marca y paleta extraída del **logo oficial de Electrorex**.

---

## 1. Logo Oficial Recortado y Sin Fondo

Los activos oficiales ya están recortados y con fondo transparente en `docs/assets/`:
- **[electrorex-logo-light.png](./assets/electrorex-logo-light.png)** — Logo completo para fondos claros (`#FFFFFF` / `#F3F4F2`, navbar principal).
- **[electrorex-logo-dark.png](./assets/electrorex-logo-dark.png)** — Logo completo con texto blanco para fondos oscuros (`#0A0F0C`, footer / README oscuro / video).
- **[electrorex-emblem.png](./assets/electrorex-emblem.png)** — Isotipo solo (escudo + dinosaurio circuito) para favicons, badges e íconos de dispositivo.

---

## 2. Paleta de Colores (Extraída del Logo Oficial)

A diferencia de las típicas webs cripto recargadas de neón oscuro, la interfaz principal adopta una **estética institucional clara, aireada y casi sin bordes**, usando el verde selva del logo como acento protagonista:

| Token | Hex | Origen / Uso en la UI |
| :--- | :--- | :--- |
| `--bg-canvas` | `#F3F4F2` | Fondo mineral claro principal |
| `--bg-surface` | `#FFFFFF` | Navbar flotante, tarjetas de dispositivo y modales (sin bordes gruesos, separación por superficie y sombra ultra sutil) |
| `--bg-subtle` | `#EAECE8` | Superficies secundarias, pills inactivas y hover suave |
| `--text-primary` | `#111814` | Titulares editoriales grandes, botones primarios oscuros y cifras clave |
| `--text-secondary` | `#4A5D53` | Subtítulos, descripciones y texto secundario (`REX`) |
| `--rex-green` | `#2CA866` | **Verde principal del logo Electrorex** (badges activos, estados `ONLINE`, CTAs destacados) |
| `--rex-green-bright` | `#37AD6B` | Acento brillante para botones CTA de navbar y **cinta/ticker inferior en vivo** |
| `--rex-green-deep` | `#19724F` | Verde bosque oscuro del escudo (hover, iconos, texto sobre menta) |
| `--rex-mint` | `#D9EFE2` | Fondo suave de neblina/badges y resaltados de estado |
| `--border-hairline` | `rgba(17, 24, 20, 0.08)` | Líneas mínimas únicamente en inputs o botones secundarios |
| `--status-warn` | `#D97706` | `TX_PENDING` / espera de confirmación |
| `--status-danger` | `#DC2626` | `Kill Switch` / `ERR_NO_SIGNAL` |

---

## 3. Estructura de la Interfaz

### A. Landing Page (`/`)
1. **Navbar Flotante (`rounded-2xl bg-white shadow-sm`):**
   - Izquierda: `electrorex-logo-light.png`.
   - Centro: enlaces limpios (`Arquitectura`, `Casos de uso`, `Librerías y SDKs`, `Dashboard`).
   - Derecha: `Iniciar sesión` + botón verde `#37AD6B` **`Comenzar`**.
2. **Hero Editorial Asimétrico (2 columnas):**
   - **Columna Izquierda:**
     - Titular grande limpio (`text-5xl / 6xl`, peso `500/600`, tracking apretado): *"Tu Hardware Firmando en Solana."*
     - Franja destacada en blanco: **"Cada microcontrolador con su propia wallet en el RPC."**
     - Descripción breve + 2 botones: **`Comenzar →`** (`#111814` texto blanco) y **`Librerías y SDKs`** (outline limpio).
   - **Columna Derecha:**
     - **Pieza visual protagonista** definida en el Plan de Assets abajo (dinosaurio electrónico con trazas PCB y marco escáner limpio).
3. **Ticker Bar Inferior Fijo/Anclado (Verde Electrorex `#37AD6B` con texto mono `#0D1912`):**
   - Muestra en tiempo real actividad de Devnet y flota:
     `ESP8266-P1 ONLINE · nadevrix/S1/P1 · COCACOLA 2 BS · SOLANA DEVNET · TX 5xK9...mP3q`

### B. Panel de Control (`/dashboard`) — Minimalista Institucional
- **Cero ruido visual:** sin botones de `Select Wallet`, sin botones de `"Demo Rápida"` ni `"Simular"`, sin píldoras de colores amontonadas.
- **Navegación lateral limpia:** `Servidores` | `API Keys` | `Transacciones RPC` | `Webhooks` | `SDK ESP8266`.
- **Flujo jerárquico claro:**
  1. **Servidores (`/dashboard`):** lista limpia de servidores + botón **`+ Crear Servidor`**.
  2. **Dentro del Servidor (`/dashboard/servers/[id]`):** muestra su `server_key` y la sección **"Microcontroladores"** con el botón **`+ Crear Microcontrolador`** (al crearlo se genera su wallet única en Solana Devnet).
  3. **Detalle del Microcontrolador (`/dashboard/devices/[id]`):** ruta `<user>/<server>/<device>`, wallet pública + enlace a Solana Explorer, catálogo libre, retiros (ingresando dirección destino Solana), código `.ino` personalizado + descarga de `Electrorex-ESP8266.zip`, e historial real del RPC.
  4. **API Keys (`/dashboard/api-keys`):** crear, nombrar, copiar (1 vez) y revocar llaves `erx_live_...` para sistemas externos.

---

## 4. Plan y Catálogo de Assets Visuales (`docs/assets/`)

> **Regla:** Cada imagen tiene un espacio exacto en la interfaz y respeta la paleta `#F3F4F2` + `#2CA866` + `#19724F` + `#111814`.

| ID | Archivo | Qué muestra | Dónde entra en la UI |
| :--- | :--- | :--- | :--- |
| **Asset 1 (Hero Principal)** | [asset-hero-electrorex.png](./assets/asset-hero-electrorex.png) | Busto robótico T-Rex verde esmeralda y carbón con trazas PCB y marco escáner blanco sobre `#F3F4F2`. | **Hero derecho de la Landing (`/`)** |
| **Asset 2 (Flujo Hardware → Solana)** | [asset-flow-esp8266.png](./assets/asset-flow-esp8266.png) | Placa **`ESP8266`** conectada por trazos verdes hacia nube y bloque Solana sobre `#F3F4F2`. | **Sección "¿Cómo funciona?" en `/`** |
| **Asset 3a (Caso Vending)** | [asset-case-vending.png](./assets/asset-case-vending.png) | Dispensador inteligente minimalista con barra LED verde y pulso QR. | **Casos de uso en `/` y selector `/demo`** |
| **Asset 3b (Caso Agro/Sensor)** | [asset-case-cow.png](./assets/asset-case-cow.png) | Vaca geométrica con collar IoT verde emitiendo señal hacia la nube. | **Casos de uso en `/` y selector `/demo`** |
| **Asset 4 (Micro-animación de Marca)** | Código CSS/SVG con [electrorex-emblem.png](./assets/electrorex-emblem.png) | Pulso de circuito verde o rotación suave durante confirmaciones `TX_PENDING` → `TX_CONFIRMED`. | **Checkout, Simulador `/demo` y Dashboard** |
