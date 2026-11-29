# 01 · Visión, Arquitectura Lógica y Casos de Uso (`Electrorex v2 · Arbitrum`)

> **Propósito:** Electrorex es una plataforma **Open Source de Wallets-as-a-Service (WaaS), Datos Inmutables y Ejecución de Smart Contracts en Arbitrum** diseñada específicamente para microcontroladores y electrónica física (`ESP8266`, `ESP32`, `Arduino`, `Raspberry Pi`).

---

## 1. Problema que Resuelve

Los equipos que desarrollan electrónica física + software para clientes B2B enfrentan tres barreras al conectar hardware con blockchain:

1. **Los microcontroladores son livianos y no manejan Web3:** Un `ESP8266` (~80 KB RAM) o un `Arduino` no puede almacenar gas, construir transacciones ABI EVM ni manejar RPCs pesados. Solo puede enviar tramas cortas por Wi-Fi o Serial.
2. **Una empresa desarrolla para múltiples clientes:** Una agencia o integrador IoT necesita aislar los dispositivos, API Keys, Webhooks y logs de cada cliente dentro de un mismo panel sin mezclar credenciales.
3. **Los datos físicos necesitan ser descentralizados e integrables:** Cuando entra una moneda física en una expendedora o un sensor industrial mide un estado, ese hecho debe quedar **inmutable en blockchain** y disponible en tiempo real para que el sistema web del cliente o sus propios contratos reaccionen.

---

## 2. Jerarquía del Sistema (`Empresa → Servidor → SP`)

```text
Cuenta Desarrolladora / Empresa (Org)
│
├── Servidor A ("maquinas-norte") ──► Red: Arbitrum One (o Arbitrum Sepolia)
│   │                                  Aísla: Server Key · API Keys · Webhooks · Contratos · Eventos
│   ├── SP1 (ESP8266 Wi-Fi)        ──► Wallet EVM única (0xA1...11) | 0 ETH en placa
│   └── SP2 (Arduino USB → RPi)    ──► Wallet EVM única (0xB2...22) | 0 ETH en placa
│
└── Servidor B ("energia-planta") ──► Red: Arbitrum One
    └── SP1 (ESP32 Wi-Fi)          ──► Wallet EVM única (0xC3...33) | 0 ETH en placa
```

- **Cuenta Empresa (`Org`):** Administra uno o varios proyectos/clientes.
- **Servidor (`Server`):** Contenedor lógico aislado por cliente (`$0` en blockchain). Tiene una **`Server Key`** (`srv_live_...`), sus propias **`API Keys`** (`erx_live_...`), **`Webhooks`**, contratos vinculados y vista aislada de eventos.
- **Microcontrolador (`SP` / Nodo):** Cada dispositivo físico recibe **su propia Wallet EVM (`0x...`)** creada gratis (`$0.00`, sin renta de cuentas). Dos `SP` que comparten la misma `Server Key` o el mismo puente USB local siempre firman y aparecen separados on-chain con su propia dirección `0x...`.

---

## 3. Dos Transportes Físicos, Una Sola Lógica

1. **Conexión Directa (`ESP8266` / `ESP32` por Wi-Fi):**
   - El chip habla directo con Electrorex vía `HTTPS` o `WSS` autenticándose con la `Server Key` del cliente + su identificador de ruta (`<org>/<server>/<sp>`), o con su `Device Secret` individual (`sec_live_...`).
2. **Conexión vía Puente Local (`Arduino` / `STM32` / sensores por USB-Serial / RS-485 → `Raspberry Pi` / `Linux`):**
   - Múltiples placas sin Wi-Fi envían sus lecturas por cable al servidor local, y el puente reenvía a Electrorex usando la `Server Key` indicando exactamente qué `SP` generó el evento.

En **ambos casos**, Electrorex identifica al `SP` exacto y ejecuta la acción en **Arbitrum** usando **la wallet única de ese `SP`**.

---

## 4. Capacidades del `SP` en Arbitrum (Sin pagos USDC complejos por ahora)

Electrorex v2 se enfoca al 100% en que la electrónica física tenga **datos verificables y acceso programable a Smart Contracts**:

1. **`RECORD_DATA` (Descentralización de Eventos y Ventas Físicas):**
   - El chip reporta un hecho físico (moneda física insertada en expendedora, estado diario de maquinaria, lectura certificada de campo) con concepto, valor y metadata libre en JSON.
   - Electrorex ancla el evento en Arbitrum bajo la identidad del `SP`, guarda el recibo indexado por Servidor y dispara el Webhook al sistema del cliente.
2. **`CALL_CONTRACT` (Contratos Propios del Cliente):**
   - El cliente puede registrar su propio Smart Contract de Arbitrum en su Servidor (con sus funciones permitidas / ABI).
   - El microcontrolador envía una orden simple (`intent`), y Electrorex ejecuta esa función en el contrato del cliente usando la wallet de ese `SP` (ej. actualizar inventario on-chain, registrar o mintear un activo RWA, activar una regla automática).
3. **`CMD → ACK` (Control Remoto Bidireccional):**
   - El sistema web del cliente (vía API Key) o un evento on-chain en Arbitrum puede enviar una orden física al `SP` por `WSS` con expiración corta (`TTL`) y recibir confirmación `ACK`.

---

## 5. Casos de Uso Objetivo (Limpios y Universales)

- **Comercio Autónomo y Máquinas Expendedoras:** Monederos físicos, lavanderías automáticas, dispensadores y kioscos que descentralizan cada venta física en Arbitrum en tiempo real para evitar alteración de caja y conectar su ERP vía Webhooks.
- **Telemetría, Energía e Infraestructura:** Medidores inteligentes, estaciones solares, sensores de cadena de frío y controladores industriales que registran estados diarios o alertas críticas directamente en blockchain.
- **Sistemas RWA y Activos de Terceros:** Plataformas externas (agro, trazabilidad logística, certificación industrial) que conectan sus sensores/balanzas a Electrorex para alimentar sus propios Smart Contracts en Arbitrum.
