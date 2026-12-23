# 02 · Cómo se conecta una placa y qué la protege

Explicación en palabras. La norma exacta, campo por campo, está en [02-hardware-protocol.md](./02-hardware-protocol.md).

## 1. Tres formas de conectarse

| | Para qué placas | Cómo |
| :--- | :--- | :--- |
| **Por internet** | ESP32, ESP8266, Raspberry Pi | HTTPS para actuar y WebSocket para recibir órdenes al instante. Todo por el puerto 443. |
| **Por cable** | Arduino Uno, Nano, Mega, STM32 | Líneas de texto a un módulo Wi-Fi (ESP8266, ESP32) o, por USB, a una computadora, que las reenvía. Puede hacer lo mismo que las demás: pagar, cobrar, leer contratos y firmar. |
| **Con mensajes propios** | Cualquier otro aparato o servidor | El dueño programa los mensajes HTTPS con su ruta y su clave. El panel se los da listos para copiar. |

## 2. Quién firma

| Nivel | Llave de la wallet | Hay que confiar en |
| :--- | :--- | :--- |
| **1 · Gestionada** (la normal) | Cifrada en el gateway | Quien opera el gateway |
| **2 · En la placa** (avanzada, solo por API) | Dentro del ESP32 o la Raspberry Pi | Nadie más que la placa |

En el nivel 1 la placa solo guarda un **secreto** que demuestra quién es. Nunca viaja: cada pedido va firmado con él (HMAC-SHA256) y con la hora. La wallet completa (`send`, `call`, `sign`…) es del nivel 1.

## 3. Qué pasa cuando la placa paga

1. La placa pide: "envía 0.01 ETH a esta dirección", con un `event_id`.
2. El gateway revisa la firma, la pausa, el límite diario, el saldo, y prueba la acción sin enviarla.
3. Si algo está mal, contesta enseguida con el motivo. Si está bien, contesta `202` y la pone en cola.
4. Firma con la llave de esa placa y la envía. El relayer paga el gas.
5. La placa se entera del resultado con `wait()` o por su conexión abierta; el dueño, en el panel o por webhook.

## 4. Si algo sale mal

| Situación | Qué ocurre |
| :--- | :--- |
| Se corta el Wi-Fi a mitad de un pago | La placa reintenta con el mismo `event_id`. Se paga una sola vez. |
| Se corta la conexión del puente USB | Los registros esperan en cola (con un módulo Wi-Fi se rechazan). Los pagos **no**: se rechazan, para que no salgan horas después. |
| El programa entra en un bucle | Lo frenan el límite de ETH, el de acciones por día y el de pedidos por minuto. |
| Roban la placa o su secreto | El dueño la pausa y cambia el secreto. La wallet y el saldo siguen iguales. |
| Una orden llega tarde | Trae vencimiento: la placa no la cumple. |

El límite diario cuenta ETH, no tokens. Una placa con tokens valiosos debería estar en "Only approved contracts".
