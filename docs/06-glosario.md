# 06 · Glosario

- **Placa** (*board* en pantalla; `device` o `SP` en el código): un microcontrolador o computadora pequeña con su propia wallet. Su ruta es `<usuario>/<proyecto>/<placa>`.
- **Proyecto** (*project*; `server`): grupo de placas que comparten contratos aprobados, API keys y avisos (webhooks). Está aislado de los demás.
- **Wallet de la placa** (`device_wallet`): su dirección `0x…` en Arbitrum. No cambia nunca.
- **Dueño** (`owner`): quien creó la cuenta. Carga la wallet, pone los límites y puede sacar el dinero.
- **Secreto de la placa** (`sec_live_…`): demuestra quién es la placa. No es la llave de la wallet; si se filtra, se cambia y el dinero sigue donde estaba.
- **Clave del proyecto** (`srv_live_…`, *Server Key*): la usa el puente USB. Vale para todas las placas del proyecto.
- **API key** (`erx_live_…`): para que el servidor del cliente lea la actividad y envíe órdenes. No mueve dinero ni ve secretos.
- **Acción de wallet**: enviar, enviar un NFT o llamar un contrato. Cada una es una transacción.
- **Contrato aprobado** (en la API, *linked*): contrato que el dueño autorizó. Solo importa en las placas limitadas a "Only approved contracts".
- **SDK**: la librería que va dentro de la placa y maneja su wallet. Es uno solo, en Arduino, Python y Node.js.
- **Límite diario**: ETH que la placa puede gastar en 24 horas. No cuenta tokens.
- **Orden** (*order*; `CMD`): algo que el dueño le pide a la placa. Vence pronto y la placa contesta (`ACK`) si la cumplió.
- **Registro** (`RECORD_DATA`): dato que la placa deja escrito en Arbitrum.
- **Relayer**: cuenta de Electrorex que paga el gas. No puede usar el dinero de las placas.
- **Pausa** (*Kill Switch*): la wallet deja de firmar en el acto.
- **`event_id`**: identificador de cada acción. Repetirlo no la ejecuta dos veces.
- **Testnet** (Arbitrum Sepolia): red de prueba. El ETH es gratis y no vale nada.
