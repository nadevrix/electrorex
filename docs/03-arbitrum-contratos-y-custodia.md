# 03 · Contratos en Arbitrum y custodia

Los contratos de `contracts/src/` son piezas internas: el usuario no los ve ni los configura. Las tiendas, los tokens y los NFT que usa una placa son de otros.

## 1. Dos piezas

| Contrato | Para qué |
| :--- | :--- |
| `ElectrorexDeviceAccount` | Hace que la wallet de la placa actúe sin tener gas. Con EIP-7702, la dirección de la placa usa este código: comprueba su firma y ejecuta la acción. El contrato de destino ve `msg.sender = wallet de la placa`. También le permite recibir NFT. |
| `ElectrorexRegistry` | Guarda quién es el dueño de cada placa y sus reglas (activa o en pausa, a qué contratos puede llamar), y emite los registros de datos. |

Ninguno tiene administrador ni se puede actualizar. Crear una wallet no cuesta nada: la placa se inscribe con su primera acción.

## 2. Tres llaves

| Llave | Quién la tiene | Puede | No puede |
| :--- | :--- | :--- | :--- |
| **Placa** | El gateway, cifrada (AES-256-GCM) | Actuar con su wallet | Salir del gateway: nadie más la tiene, y el gateway no firma lo que el dueño no permite |
| **Dueño** | `PLATFORM_OWNER_PRIVATE_KEY`, en nombre del cliente | Pausar, cambiar la llave de la placa, autorizar contratos | Firmar por la placa |
| **Relayer** | `RELAYER_PRIVATE_KEY` | Pagar el gas | Usar el dinero de las placas |

En producción son tres llaves distintas. **Antes de manejar dinero real** hay que sacar `MASTER_KEY` del entorno del servidor y ponerla en un servicio de llaves (KMS), y auditar los contratos.

## 3. Reglas de la wallet

- **Abierta (por defecto):** el dueño autoriza `ANY_TARGET` una sola vez y la placa puede actuar sobre cualquier dirección, salvo el propio registro.
- **Solo contratos aprobados:** se retira `ANY_TARGET` y se autoriza cada contrato por separado. Se cumple también dentro del contrato, no solo en el gateway.
- **Límites del gateway:** ETH en 24 horas, acciones por día y gas por transacción. Los envíos que hace el dueño desde el panel no cuentan.

### Qué hace cumplir cada parte

| Regla | Gateway | Arbitrum |
| :--- | :--- | :--- |
| Pausa de la placa | Sí: deja de firmar al instante | El registro la admite (`setPolicy`), pero el panel todavía no la envía |
| Solo contratos aprobados | Sí | Sí, en cada acción pagada por el relayer (`isExecutionAllowed`) |
| ETH por día y acciones por día | Sí | No |
| Una acción no se ejecuta dos veces | Sí (`event_id`) | Sí (número de la cuenta) |

**Lo que esto no cubre.** Las reglas en Arbitrum frenan las acciones que pasan por `execute`. Quien tuviera la llave de la wallet podría enviar transacciones comunes sin pasar por ahí, y por eso esa llave no sale del gateway. Con una placa que guarda su propia llave (nivel 2), los límites dependen de que la llave siga en la placa. Una acción que falló en Arbitrum se puede volver a enviar hasta que vence su firma: el gateway usa vencimientos cortos.

## 4. Firmas

Los mensajes son EIP-712, con fecha de vencimiento y un número que no se repite. Los tipos exactos están en [02-hardware-protocol.md §5](./02-hardware-protocol.md).

## 5. Tienda de ejemplo

`contracts/src/examples/DemoStore.sol` es una tienda de terceros: quien paga el precio recibe un NFT como comprobante, sea persona o placa. No depende de Electrorex. `CoinCredit.sol` es un token de ejemplo que solo pueden crear las máquinas autorizadas.

## 6. Publicar

```bash
DEPLOYER_PRIVATE_KEY=0x... pnpm --filter @electrorex/contracts deploy:sepolia
```

Guarda las direcciones en `contracts/deployments/<red>.json`, de donde las toma el gateway. También se pueden fijar por variables (§7).

### Publicados hoy

| Red | Contrato | Dirección |
| :--- | :--- | :--- |
| Arbitrum Sepolia | `ElectrorexRegistry` | [`0x40f78b3f78c7e0060f7b0dcbee954080036a40a6`](https://sepolia.arbiscan.io/address/0x40f78b3f78c7e0060f7b0dcbee954080036a40a6) |
| Arbitrum Sepolia | `ElectrorexDeviceAccount` | [`0x54caec70ed8ee02785b768f37a7722f7063c95e2`](https://sepolia.arbiscan.io/address/0x54caec70ed8ee02785b768f37a7722f7063c95e2) |
| Arbitrum Sepolia | `DemoStore` (tienda de ejemplo) | [`0xd9309547c396132480a150bbf3687f28ff1da1b8`](https://sepolia.arbiscan.io/address/0xd9309547c396132480a150bbf3687f28ff1da1b8) |
| Arbitrum One | | Todavía no. El panel la muestra como `Soon` |

No hace falta publicarlos otra vez para usar Arbitrum Sepolia: no tienen dueño, así que cualquier gateway puede usar estos.

## 7. Agregar otra red de Arbitrum

Las redes salen de una sola lista, `apps/gateway/src/config/networks.ts`. Para sumar otra:

1. Agregarla a esa lista: nombre, RPC, explorador y tokens conocidos.
2. Agregarla a `contracts/hardhat.config.ts` y publicar con `scripts/deploy.ts`.
3. Definir sus variables, derivadas del nombre: `arbitrum-sepolia` → `REGISTRY_ADDRESS_ARBITRUM_SEPOLIA`, `DEVICE_ACCOUNT_ADDRESS_ARBITRUM_SEPOLIA` y `ARBITRUM_SEPOLIA_RPC_URL`.

4. Nombrarla en `ENABLED_CHAINS`. Tener los contratos no alcanza: una red se abre solo cuando alguien la nombra.

La red necesita EIP-7702. Una placa conserva su dirección en todas, y los SDK no cambian: la placa no sabe en qué red está.

## 8. Abrir Arbitrum One

El panel muestra las dos redes: `Testnet` funciona y `Mainnet` dice `Soon` hasta que el gateway la abre. Abrirla es dinero real, así que son pasos a propósito:

1. Hacer lo de "Antes de manejar dinero real" (§2): llaves en un KMS y contratos auditados.
2. Publicar: `DEPLOYER_PRIVATE_KEY=0x... pnpm --filter @electrorex/contracts deploy:arbitrum`. Queda `contracts/deployments/arbitrumOne.json`.
3. Cargar con ETH de Arbitrum One la cuenta del relayer.
4. Poner `ENABLED_CHAINS=arbitrum-one` y publicar. En Cloudflare, además, sumar ese archivo en `apps/cloudflare/gateway/src/files.ts`.
5. `GET /health` tiene que listar `arbitrum-one` en `enabledChains`. Desde ahí el interruptor del panel deja elegirla, y cada proyecto nuevo se crea en la red elegida.

Si falta un contrato o la red está mal escrita, el gateway no arranca y dice por qué.
