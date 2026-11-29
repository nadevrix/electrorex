# 03 · Contratos Solidity en Arbitrum, Wallets EVM y Custodia (`Electrorex v2`)

> **Decisión clave:** La capa on-chain migra de Rust/Anchor (Solana) a **Solidity (EVM estándar) sobre Arbitrum**, priorizando **Arbitrum One** (producción) y **Arbitrum Sepolia** (pruebas). Base u otras L2s EVM quedan compatibles para fases futuras usando las mismas wallets `0x...`.

---

## 1. Economía EVM: `$0.00` Crear y Mantener Wallets

A diferencia de Solana (donde cada PDA y cada cuenta ATA de token bloquea SOL como renta), en **Arbitrum (EVM)**:
1. **Generar una wallet `0x...` cuesta `$0.00`:** El algoritmo `secp256k1` produce la dirección offline sin necesidad de activar cuentas on-chain.
2. **Mantener una wallet en el tiempo cuesta `$0.00`/mes:** No existe renta por almacenamiento ni por recibir tokens ERC-20.
3. **Misma dirección en toda EVM:** Si más adelante un Servidor habilita **Base** además de **Arbitrum**, la dirección `0x...` del `SP` es exactamente la misma (solo cambian balances, nonces y el gas del Relayer por red).
4. **Registro ligero (*Lazy / Minimal Storage*):** Crear un `SP` en el dashboard cuesta **`$0.00`** de gas hasta que realmente firma su primer evento o interactúa on-chain.

---

## 2. Separación Estricta de Roles (Modelo Sin Custodia Abusiva)

Para que el sistema sea seguro en producción con clientes reales, se separan 3 roles:

| Rol | Quién lo controla | Qué puede hacer | Qué NO puede hacer |
| :--- | :--- | :--- | :--- |
| **`Owner`** | Wallet del **Cliente** (ej. MetaMask / Safe) o cuenta administradora asignada por él | Pausar/activar dispositivos, autorizar contratos permitidos (`whitelist`), cambiar destino de retiro y retirar fondos. | — |
| **`Device (SP)`** | Llave `0x...` única del microcontrolador (custodiada cifrada en Gateway o en el chip en Nivel 2) | Registrar eventos (`RECORD_DATA`), confirmar `ACK` y ejecutar llamadas permitidas (`CALL_CONTRACT`). | No puede retirar fondos hacia direcciones no autorizadas por el `Owner`. |
| **`Relayer / Fee Payer`** | Wallet patrocinadora de **Electrorex** en Arbitrum | Pagar el gas de Arbitrum para que el microcontrolador opere siempre con **`0 ETH`**. | No puede falsificar firmas en Nivel 2 ni apropiarse de activos del cliente. |

---

## 3. Cómo Opera un `SP` con `0 ETH` en Arbitrum

En EVM una wallet normal (`EOA`) necesita ETH para pagar su propio gas. Para mantener la regla invariante de **`0 ETH` en el hardware**, la arquitectura usa dos mecanismos complementarios:

1. **Meta-Transacciones (`EIP-712` + `Relayer`) para el Contrato Core (`ElectrorexRegistry.sol`):**
   - La wallet del `SP` firma off-chain un mensaje estructurado `EIP-712` (`deviceId`, `nonce`, `item/subject`, `payloadHash`).
   - El **Relayer** de Electrorex envía la transacción a Arbitrum pagando el gas; el contrato verifica `ecrecover` contra la `deviceWallet` autorizada y emite el evento on-chain.
2. **Smart Account (`ERC-4337` / `EIP-7702`) + `Paymaster` (o Proxy Autorizado) para `CALL_CONTRACT` externo:**
   - Cuando el hardware debe interactuar con **contratos de terceros** que no soportan meta-transacciones (ej. el contrato de tokens o inventario del cliente), un **Paymaster** o módulo de cuenta inteligente permite que el `SP` actúe con `msg.sender` propio mientras Electrorex patrocina el gas bajo reglas estrictas de cuota.

---

## 4. Diseño del Contrato `ElectrorexRegistry.sol` (Optimizado para Gas L2)

En Solidity, escribir en `storage` cuesta mucho más que emitir `event` logs. Por ello el contrato almacena únicamente lo mínimo indispensable:

### Estado Mínimo (`mapping(bytes32 routeHash => DeviceConfig)`)
- `address owner` — Dueño del dispositivo/servidor.
- `address deviceWallet` — Dirección EVM (`0x...`) única de ese `SP`.
- `uint64 nonce` — Contador monótono anti-replay on-chain.
- `bool isActive` — Kill Switch on-chain.

### Funciones Principales (`contracts/src/ElectrorexRegistry.sol`)
1. `registerDevice(bytes32 routeHash, string route, address deviceWallet)` y `registerDeviceWithSig(...)` — Registro explícito o autorizado vía `EIP-712` del `Owner`.
2. `bootstrapAndRecordEventWithSig(...)` — Registro *lazy* (`$0` al crear el `SP` en la web) + primer evento en una sola transacción pagada por el `Relayer`.
3. `recordEventWithSig(...)` — Verifica firma `EIP-712` de `deviceWallet`, incrementa `nonce` y emite el log indexable:
   ```solidity
   event DeviceDataRecorded(
       bytes32 indexed routeHash,
       address indexed deviceWallet,
       uint8 indexed kind,
       bytes32 subjectHash,
       uint256 numericValue,
       string unit,
       bytes32 payloadHash,
       uint64 nonce
   );
   ```
4. `setDevicePolicy(...)` / `setContractWhitelist(...)` (y variantes `*WithSig`) — Solo `owner`: Kill Switch (`isActive`), rotación de `deviceWallet` y autorización explícita de contratos externos.
5. `executeContractIntentWithSig(...)` — Ejecución controlada hacia contratos externos autorizados en `whitelist` por el `owner`, protegida con `nonReentrant`.

---

## 5. Despliegues Verificados

| Red | Chain ID | Contrato `ElectrorexRegistry` | Relayer Testnet | Explorador |
| :--- | :--- | :--- | :--- | :--- |
| **Arbitrum Sepolia** | `421614` | `0xd5acc458ebce052339491ef8f4c86e41897a02e0` | `0xfadd71bE794B5e2ee051e1291E1b3Bce80Fd0bCe` | [Ver en Sepolia Arbiscan](https://sepolia.arbiscan.io/address/0xd5acc458ebce052339491ef8f4c86e41897a02e0) |
