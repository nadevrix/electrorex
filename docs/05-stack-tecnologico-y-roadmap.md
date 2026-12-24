# 05 · Tecnologías, publicación y próximos pasos

## 1. Tecnologías

| Parte | Con qué | Por qué |
| :--- | :--- | :--- |
| Contratos | Solidity 0.8.28, Hardhat 3, viem | Lo estándar en Arbitrum |
| Backend | TypeScript y viem. En Cloudflare, un Durable Object; en tu computadora, Node.js con Fastify | Las rutas y las reglas son las mismas en los dos. Solo cambia quién recibe el pedido |
| Panel | Next.js 15, Tailwind CSS 4, three.js | Son archivos fijos, sin servidor propio. La escena 3D se descarga solo cuando hace falta |
| Asistente | `deepseek-v4.1-flash` en Adaption | Es un modelo abierto y contesta en 1 a 4 segundos. Acepta 25 preguntas por minuto; las demás esperan en fila. Se cambia con `AI_URL`, `AI_MODEL` y `AI_KEY` |
| Datos | PostgreSQL (Neon). En desarrollo, PGlite | PGlite no necesita instalar nada |
| Placas | C++, Python, TypeScript | Hablan solo con el gateway, nunca con la blockchain |

## 2. Publicación

- **Cloudflare** para todo: la web en Pages (`electrorex.pages.dev`) y el gateway en un Worker con un Durable Object, que mantiene abiertas las conexiones de las placas. **Neon** para la base de datos.
- **El puente de Rex** (`apps/ai-bridge`) es una función de Neon, `rexbridge`. Existe porque Adaption rechaza lo que sale de Cloudflare. No guarda la key: solo deja pasar la que coincide con `KEY_SHA256`, así que al cambiar de key hay que cambiar también esa huella. `AI_URL` es la dirección del puente.
- **No se duerme.** Cuando no pasa nada, el gateway descansa sin cortar las conexiones ni gastar base de datos, y despierta con el primer pedido.
- **Todo lo importante vive en la base.** El gateway puede apagarse en cualquier momento: al volver, sigue los pagos desde lo que quedó anotado.
- **Un pago se firma y se anota antes de enviarlo.** Si el servidor se corta en el medio, se vuelve a enviar la misma transacción firmada, así que nunca se paga dos veces.
- **Límites del plan gratis:** 100 000 pedidos al día y 50 pedidos hacia afuera por turno (un pago usa unos 15).
- **Dominio propio antes de instalar placas en la calle.** Su dirección queda grabada en el código: cambiarla obliga a reprogramarlas una por una.

### Pasos

1. Publicar los contratos ([03 §6](./03-arbitrum-contratos-y-custodia.md)). Las dos direcciones quedan anotadas solas.
2. Escribir los secretos en `.secrets/cloudflare.env`, que no entra al repositorio. La lista está en `scripts/deploy-cloudflare.sh`.
3. Cargar con ETH la cuenta de `RELAYER_PRIVATE_KEY`.
4. `pnpm deploy:cloudflare`: prepara la web, actualiza la base y publica todo.
5. Abrir `/health` y comprobar `"liveEnabled": true`. Si es `false`, las wallets responden `503`: nunca se finge un pago.

**`MASTER_KEY` cifra las llaves de todas las wallets.** Hay que guardar una copia en un lugar seguro: si se pierde, se pierden las wallets.

## 3. Repositorio

Es público, con licencia MIT. No entran secretos, llaves ni archivos generados. `.env.example` lista las variables, sin valores.

## 4. Próximos pasos

| Etapa | Qué |
| :--- | :--- |
| **Hecho** | Wallet básica: saldo, enviar, NFT, usar y leer contratos, firmar. Límites, panel nuevo, SDK de Arduino, Python y TypeScript, y tienda de ejemplo. Contratos en Arbitrum Sepolia, publicación en Cloudflare, y Rex, que arma la máquina y la muestra funcionando. |
| **Ahora** | Probar con placas reales. |
| **Después** | Acciones listas: `swap`, `buyNFT` y `sellNFT`. Límite diario también para tokens. |
| **Antes del dinero real** | Llaves en un KMS, auditoría de los contratos, recuperación de cuentas y planes de pago. |
