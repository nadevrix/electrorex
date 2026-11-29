# 03 · Programa Solana (Rust / Anchor en Devnet), Wallets y Custodia

> **Aclaración clave:** **Rust (Anchor)** se usa **únicamente en el Smart Contract desplegado en Solana Devnet** (`27ujw8mnSokksbNTHzNpViYdNw4BzFyS6zzzrT4D1mNv`). Los microcontroladores y servidores locales usan **C/C++**, **Python** o **Node.js**.

---

## 1. Modelo On-Chain: Wallet Única por Microcontrolador (`device_wallet`)

1. **`device_wallet` (1 Public Key Solana por Microcontrolador `SP`):**
   - Al crear un **Microcontrolador** dentro de un Servidor (`POST /v1/servers/:slug/devices`), Electrorex genera su par de llaves Ed25519 cifrado en PostgreSQL y registra su PDA on-chain mediante `register_device(route = "<usuario>/<servidor>/<sp>", device_wallet)`.
   - Esta `device_wallet` aparece en **Solana Explorer / RPC** como la identidad única firmante de ese chip específico (`0 SOL` requeridos para firmar gracias al `Fee Payer`).
2. **Servidor (`server`) como contenedor lógico y de credenciales (`0 SOL`):**
   - El **Servidor** aísla `API Keys`, `Webhooks`, `Server Key` y `Eventos RPC` en PostgreSQL sin requerir wallet propia ni gastar renta en blockchain.
3. **Sin USDC obligatorio en el MVP:**
   - Activar tokens SPL/USDC exige crear Associated Token Accounts (~`0.002039 SOL` de renta por cuenta) más mints de prueba en Devnet. El MVP opera con **monedas/unidades libres en eventos** (`Bs`, `USD`, `°C`) y **SOL nativo** en la bóveda individual de cada `SP`. El soporte SPL/USDC permanece en el contrato Rust para uso futuro.

---

## 2. Modelo Fee Payer (`0 SOL` en Hardware)

```text
Transacción Solana Devnet (sign_device_event)
├── Fee Payer (Gas): platform_fee_payer  (~0.000005 SOL patrocinado)
└── Signer (Chip):   device_wallet       (0 SOL, Public Key única del SP)
```

---

## 3. Instrucciones Utilizadas del Smart Contract (`27ujw8mnSokksbNTHzNpViYdNw4BzFyS6zzzrT4D1mNv`)

| Instrucción Anchor | Uso en Electrorex |
| :--- | :--- |
| `initialize_platform` | Inicializa tesorería y `fee_bps` global una sola vez. |
| `register_device` | Registra la PDA y `sol_vault` del **Microcontrolador (`SP`)** vinculando su `device_wallet` única. |
| `sign_device_event` | Firma en Devnet un registro/venta libre de ese `SP`, guardando `item_code` + SHA-256 del payload completo (`item`, `amount`, `currency`, `sp`, `data`). |
| `withdraw_sol` | Retira SOL nativo desde la bóveda PDA o wallet del `SP` hacia cualquier dirección Solana externa elegida por el dueño. |
| `set_device_policy` | Permite pausar el `SP` (Kill Switch) o ajustar su límite si el dueño habilita límites manuales. |
