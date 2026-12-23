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
| **Placa** | El gateway, cifrada (AES-256-GCM) | Actuar con su wallet | Saltarse la pausa ni la lista de contratos del dueño |
| **Dueño** | `PLATFORM_OWNER_PRIVATE_KEY`, en nombre del cliente | Pausar, cambiar la llave de la placa, autorizar contratos | Firmar por la placa |
| **Relayer** | `RELAYER_PRIVATE_KEY` | Pagar el gas | Usar el dinero de las placas |

En producción son tres llaves distintas. **Antes de manejar dinero real** hay que sacar `MASTER_KEY` del entorno del servidor y ponerla en un servicio de llaves (KMS), y auditar los contratos.

## 3. Reglas de la wallet

- **Abierta (por defecto):** el dueño autoriza `ANY_TARGET` una sola vez y la placa puede actuar sobre cualquier dirección, salvo el propio registro.
- **Solo contratos aprobados:** se retira `ANY_TARGET` y se autoriza cada contrato por separado. Se cumple también dentro del contrato, no solo en el gateway.
- **Límites del gateway:** ETH en 24 horas, acciones por día y gas por transacción. Los envíos que hace el dueño desde el panel no cuentan.

## 4. Firmas

Los mensajes son EIP-712, con fecha de vencimiento y un número que no se repite. Los tipos exactos están en [02-hardware-protocol.md §5](./02-hardware-protocol.md).

## 5. Tienda de ejemplo

`contracts/src/examples/DemoStore.sol` es una tienda de terceros: quien paga el precio recibe un NFT como comprobante, sea persona o placa. No depende de Electrorex. `CoinCredit.sol` es un token de ejemplo que solo pueden crear las máquinas autorizadas.

## 6. Publicar

```bash
DEPLOYER_PRIVATE_KEY=0x... pnpm --filter @electrorex/contracts deploy:sepolia
```

Guarda las direcciones en `contracts/deployments/<red>.json`, de donde las toma el gateway. También se pueden fijar por variables (§7).

> El registro publicado antes en Arbitrum Sepolia (`0xd5acc458ebce052339491ef8f4c86e41897a02e0`) es de una versión anterior y **no sirve** con este código. Hay que publicar los dos contratos de nuevo.

## 7. Agregar otra red de Arbitrum

Las redes salen de una sola lista, `apps/gateway/src/config/networks.ts`. Para sumar otra:

1. Agregarla a esa lista: nombre, RPC, explorador y tokens conocidos.
2. Agregarla a `contracts/hardhat.config.ts` y publicar con `scripts/deploy.ts`.
3. Definir sus variables, derivadas del nombre: `arbitrum-sepolia` → `REGISTRY_ADDRESS_ARBITRUM_SEPOLIA`, `DEVICE_ACCOUNT_ADDRESS_ARBITRUM_SEPOLIA` y `ARBITRUM_SEPOLIA_RPC_URL`.

La red necesita EIP-7702. Una placa conserva su dirección en todas, y los SDK no cambian: la placa no sabe en qué red está.
