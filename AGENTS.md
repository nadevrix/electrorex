# AGENTS.md: guía rápida de Electrorex

> Punto de partida para el equipo y para asistentes de IA. Si hay dudas, **lee `docs/` antes de cambiar el código**.

## 1. Qué es, en 60 segundos

**Electrorex da una wallet a cada microcontrolador.** La placa es la usuaria: tiene una sola wallet en Arbitrum, siempre la misma, y con el SDK hace lo que haría una persona: pagar, comprar, vender, enviar tokens y NFT, usar contratos de otros y firmar mensajes.

- **La placa pide y nosotros firmamos.** Un ESP8266 o un Arduino no pueden manejar una wallet, así que el gateway guarda la llave cifrada, prepara la transacción, la firma y la envía. En la placa queda una línea: `board.wallet.send(shop, "0.01")`.
- **La red la pagamos nosotros; lo que compra lo paga la placa.** El relayer cubre el gas. Las compras salen del saldo de la wallet, que carga el dueño.
- **Los contratos son de terceros.** Tiendas, tokens y NFT los crean otros. Los contratos de `contracts/src/` son piezas internas: hacen que la placa sea `msg.sender` sin tener gas.
- **El dueño pone los límites:** gasto diario, cantidad de acciones, "solo contratos aprobados" y pausa.
- **Red:** Arbitrum Sepolia ahora, Arbitrum One después.

Registrar datos (`recordEvent`), recibir órdenes (`CMD → ACK`) y los webhooks siguen disponibles, como complemento de la wallet.

## 2. Palabras

| En pantalla | En la API y el código | Qué es |
| :--- | :--- | :--- |
| Board | `device`, `SP` | Un microcontrolador con su wallet |
| Project | `server` | Grupo de placas que comparten contratos, API keys y webhooks |
| Order | `command` (`CMD`) | Algo que se le pide a la placa |
| Activity | `event` | Algo que la placa hizo |

## 3. Reglas de trabajo

1. **Documentación primero.** Un protocolo, esquema o módulo nuevo se escribe en `docs/` antes que en el código. Si no coinciden, uno de los dos está mal y se corrige.
2. **Cero secretos en Git:** ni llaves, ni credenciales, ni archivos generados.
3. **Móvil primero:** toda pantalla funciona desde 360 px sin desbordarse.
4. **Solo datos reales en pantalla.** Nunca se finge un pago: sin conexión a Arbitrum, la wallet responde `503`.
5. **Errores en palabras:** qué pasó y qué hacer. "Not enough ETH: the wallet has 0.09 and this needs 5".

## 4. Mapa de documentos

| Para tocar… | Lee |
| :--- | :--- |
| Idea, piezas y casos de uso | [01-vision-y-arquitectura.md](./docs/01-vision-y-arquitectura.md) |
| Cómo habla una placa con el gateway (norma, byte por byte) | [02-hardware-protocol.md](./docs/02-hardware-protocol.md) |
| Seguridad del hardware, explicada | [02-protocolo-hardware-y-seguridad.md](./docs/02-protocolo-hardware-y-seguridad.md) |
| Contratos, custodia y cómo agregar otra red | [03-arbitrum-contratos-y-custodia.md](./docs/03-arbitrum-contratos-y-custodia.md) |
| API REST y webhooks (referencia) | [04-platform-api.md](./docs/04-platform-api.md) |
| Capas del backend y SDK | [04-plataforma-apis-y-sdks.md](./docs/04-plataforma-apis-y-sdks.md) |
| Tecnologías, publicación y próximos pasos | [05-stack-tecnologico-y-roadmap.md](./docs/05-stack-tecnologico-y-roadmap.md) |
| Glosario | [06-glosario.md](./docs/06-glosario.md) |
| Diseño, menús y textos | [07-identidad-visual-y-ux.md](./docs/07-identidad-visual-y-ux.md) |

## 5. Lo que nunca se rompe

1. **Una placa, una wallet.** Cambiar el secreto de la placa no cambia su dirección ni su saldo.
2. **Cada proyecto está aislado:** nadie ve ni toca placas de otro.
3. **La placa no necesita ETH para el gas.** El relayer lo paga, con topes.
4. **Tres llaves separadas:** la de la placa actúa, la del dueño decide los límites y la del relayer solo paga gas.
5. **Un `event_id`, una transacción.** Reintentar nunca paga dos veces.
6. **La placa no sabe en qué red está.** Las redes viven en `apps/gateway/src/config/networks.ts`.
