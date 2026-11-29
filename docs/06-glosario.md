# 06 · Glosario de Términos (`Electrorex v2 · Arbitrum`)

- **`Electrorex`:** Plataforma Open Source de WaaS (wallets EVM para microcontroladores), registro descentralizado de eventos físicos y ejecución de contratos en Arbitrum.
- **`Org` / `Cuenta`:** Cuenta de una empresa desarrolladora o integrador que administra múltiples clientes (`Servidores`).
- **`Server` (Servidor = Cliente / Proyecto):** Contenedor lógico aislado por cliente (`maquinas-norte`, `energia-planta`). Agrupa sus propias **API Keys**, **Webhooks**, **`Server Key`**, contratos vinculados y red Arbitrum. Cuesta `$0` en blockchain.
- **`SP` (Nodo / Microcontrolador):** Dispositivo físico (`ESP8266`, `ESP32`, `Arduino`, `Raspberry Pi`) dentro de un Servidor. Tiene **una wallet EVM única (`0x...`)** creada gratis (`$0.00`), ruta `<org>/<server>/<sp>` y `Device Secret`.
- **`deviceWallet`:** Dirección EVM (`0x...`, `secp256k1`) asignada a un `SP` específico. La misma dirección es válida en cualquier red EVM (Arbitrum hoy, Base en el futuro).
- **`Server Key` (`srv_live_...`):** Credencial compartible entre los microcontroladores Wi-Fi o puentes USB/Serial de un mismo Servidor; el campo `route` distingue exactamente qué `SP` envía el evento.
- **`Device Secret` (`sec_live_...`):** Credencial individual exclusiva de un único `SP`.
- **`API Key` (`erx_live_...`):** Llave REST aislada de un Servidor para que la app web o ERP de ese cliente lea eventos, dispare `CMD` y consulte sus `SP`.
- **`RECORD_DATA`:** Acción mediante la cual un `SP` ancla un dato o venta física inmutable en Arbitrum (ej. moneda física en máquina expendedora, estado diario).
- **`CALL_CONTRACT`:** Acción mediante la cual un `SP` ejecuta una función en un Smart Contract propio del cliente en Arbitrum autorizado en su Servidor.
- **`CMD` / `ACK`:** Orden remota enviada desde la nube hacia el `SP` por WebSocket con expiración corta (`TTL`) y su confirmación física firmada.
- **`Relayer / Fee Payer`:** Wallet de la plataforma que patrocina el gas en Arbitrum para que ningún microcontrolador necesite saldo ETH.
- **`Kill Switch`:** Bloqueo inmediato (off-chain y/o on-chain) que impide nuevas ejecuciones desde un `SP` comprometido o en mantenimiento.
