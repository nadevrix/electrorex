# 01 · Visión, Jerarquía y Flujos Operativos (`Electrorex`)

## 1. Propuesta de Valor: Wallet por Microcontrolador y Aislamiento por Servidor

1. **Aislamiento por Servidor (`1 Servidor = 1 Cliente / Proyecto`):**
   - Una empresa desarrolladora crea un **Servidor** por cliente (`cafeteria-centro`, `ganaderia-norte`).
   - Cada Servidor administra de forma aislada sus **API Keys** (`erx_live_...`), **Webhooks**, su **`Server Key`** (`srv_live_...`) y sus **Eventos RPC**. Nunca se cruzan credenciales entre clientes.

2. **Wallet Solana Única por Microcontrolador (`1 SP = 1 Public Key`):**
   - Cada microcontrolador (`sp1`, `sp2`...) dentro de un Servidor recibe su **propia `device_wallet` Ed25519** y su cuenta **PDA** en **Solana Devnet** (`27ujw8mnSokksbNTHzNpViYdNw4BzFyS6zzzrT4D1mNv`).
   - Cuando `sp1` reporta `"Pepsi"` y `sp2` reporta `"CocaCola"`, incluso si ambos comparten la misma `Server Key` por Wi-Fi o pasan por el mismo puente local USB/Serial, **en Solana RPC / Explorer firma `wallet(sp1)` por `"Pepsi"` y `wallet(sp2)` por `"CocaCola"`**.

3. **Facturación Libre On-Chain (Sin USDC obligatorio):**
   - El chip o puente envía libremente cualquier concepto, monto y moneda/unidad (`"CocaCola"`, `"2"`, `"Bs"` o `"vaca-042"`, `"38.5"`, `"°C"`), evitando crear ATAs de USDC con renta adicional en Devnet. Cada `SP` conserva además su bóveda nativa **SOL** opcional para retiros.

---

## 2. Jerarquía y Dos Transportes sobre una Misma API

```text
Cuenta Empresa (ej. "acme-iot")
│
└── Servidor "cafeteria-centro"  ──► Server Key (srv_live_...) · API Keys (erx_live_...) · Webhooks aislados
    │
    ├── SP1 (ESP8266 con Wi-Fi)  ──► Wallet Solana A (7xK...11a) | Envía por Wi-Fi: route=".../sp1", Pepsi 2 Bs
    │                                ↳ Firma en RPC con Wallet A
    │
    └── SP2 (Arduino USB → RPi)  ──► Wallet Solana B (9mP...88z) | Puente RPi envía: route=".../sp2", CocaCola 2 Bs
                                     ↳ Firma en RPC con Wallet B
```

- **Transporte Wi-Fi directo (`ESP8266` / `ESP32`):** Cada chip habla directo con Electrorex usando su `Device Secret` (`sec_live_...`) **o** la `Server Key` compartida de su Servidor + su identificador único `sp1` / `sp2`.
- **Transporte cableado (`Arduino / ESP` vía puente `Raspberry Pi / Linux`):** Varios chips sin Wi-Fi envían tramas Serial al puente local y este reenvía a Electrorex usando la `Server Key` + el `sp` origen.
- En **ambos casos** la API de Electrorex identifica qué `SP` envió el evento y firma con **la wallet Solana individual de ese `SP`**.

---

## 3. Límite Diario Manual (Opcional)
- Al crear un `SP`, el límite diario viene **desactivado por defecto** (`daily_limit_enabled = false`) para que el sistema del usuario controle libremente su operación hasta definir costos/planes futuros, con opción manual de activarlo en el detalle de cada chip.
