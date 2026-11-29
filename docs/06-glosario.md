# 06 · Glosario de Términos (`Electrorex`)

- **`Electrorex`:** Plataforma B2B de WaaS (wallets por microcontrolador), facturación Web3 libre y conectividad física sobre Solana.
- **`org` / `usuario`:** Cuenta de la empresa desarrolladora que administra uno o varios clientes (Servidores).
- **`server` (Servidor = Cliente / Proyecto):** Contenedor lógico aislado de un cliente (ej. `cafeteria-centro`). Posee sus propias **API Keys**, sus propios **Webhooks**, su **`Server Key`** y su vista de **Eventos RPC**. No tiene wallet Solana propia.
- **`sp` / `device` (Microcontrolador / Nodo):** Dispositivo físico (`ESP8266`, `ESP32`, `Arduino`, `Raspberry Pi`) dentro de un Servidor. Tiene **su propia Wallet Solana (`device_wallet`)**, PDA on-chain, bóveda SOL, ruta `<usuario>/<servidor>/<sp>` y `Device Secret`.
- **`device_wallet`:** Keypair Ed25519 única de un microcontrolador (`SP`), custodiada cifrada en PostgreSQL/Gateway. Es su Public Key visible en Solana RPC/Explorer al firmar y recibir SOL (`0 SOL` de gas requerido).
- **`API Key` (`erx_live_...`):** Llave REST exclusiva de **un Servidor** para que el software backend de ese cliente consulte sus `SP`, wallets y eventos RPC sin acceder a otros clientes.
- **`Server Key` (`srv_live_...`):** Llave del Servidor compartible entre los microcontroladores Wi-Fi o el puente cableado USB/Linux de ese cliente; el payload identifica el `SP` (`sp1` vs `sp2`) para firmar con la `device_wallet` exacta de ese chip.
- **`Device Secret` (`sec_live_...`):** Credencial individual de un `SP` concreto (alternativa aún más aislada a la `Server Key` para conexión directa Wi-Fi).
- **`Fee Payer`:** Wallet de la plataforma que paga el gas (~0.000005 SOL) para que ningún microcontrolador necesite saldo SOL para firmar.
- **`Kill Switch`:** Bloqueo inmediato en el Gateway que impide nuevas firmas desde un `SP` específico.
