# 01 · Idea y arquitectura

## 1. El problema

Para comprar algo en una blockchain hace falta una wallet: guardar una llave, armar la transacción, firmarla, tener ETH para el gas y hablar con un nodo de la red. Una persona lo resuelve con una aplicación y un clic. Un microcontrolador no puede: le falta memoria, no tiene navegador y nadie está ahí para tocar "aceptar".

**Electrorex es esa wallet.** Cada placa tiene la suya, nosotros hacemos la parte pesada y la placa la maneja por completo con un SDK.

Hay **un solo SDK, el de la placa**, en tres lenguajes: Arduino, Python y Node.js. La web o la app de cada quien no necesita nada nuestro: se encuentra con la placa en Arbitrum, por su contrato o por su dirección, como con cualquier wallet. La API para servidores es opcional y sirve para crear muchas placas de una vez o recibir avisos.

## 2. Quién hace qué

| Paso | Una persona | Una placa con Electrorex |
| :--- | :--- | :--- |
| Decidir | La persona | El código de la placa |
| Preparar la transacción | La página web | El gateway |
| Aprobar | Un clic | Los límites que puso el dueño |
| Firmar y enviar | Su wallet | El gateway, con la llave de esa placa |
| Pagar el gas | La persona | El relayer |
| Pagar la compra | Su saldo | El saldo de la placa |

```mermaid
flowchart LR
    P["Placa<br/>board.wallet.call(...)"] -->|HTTPS o WebSocket| G["Gateway<br/>revisa límites, firma, envía"]
    A["Arduino"] -->|cable| B["Módulo Wi-Fi o computadora"] --> G
    X["Cualquier otro aparato o servidor"] --> G
    G -->|"transacción, gas pagado"| W["Wallet de la placa<br/>en Arbitrum"]
    W --> T["Tiendas, tokens y NFT<br/>de terceros"]
    D["Dueño, en el panel"] -->|"carga, límites, pausa"| G
```

## 3. Qué puede hacer una placa

| Con el SDK | Para qué |
| :--- | :--- |
| `address()`, `balance()` | Mostrar su dirección y saber cuánto tiene |
| `send()` | Pagar en ETH o con un token |
| `sendNft()` | Entregar un NFT |
| `call()` | Usar cualquier contrato: comprar, vender, votar, crear un token |
| `read()` | Consultar un precio o un dato, gratis |
| `sign()` | Demostrar que un mensaje es suyo |

Como complemento, puede registrar un dato en Arbitrum (`recordEvent`) y recibir órdenes de su dueño (`onCommand`).

La wallet es normal: cualquiera puede enviarle dinero, tokens o NFT desde la suya.

## 4. Cómo se organiza

```text
Cuenta
└── Proyecto ("Kioscos del centro")     contratos aprobados · API keys · avisos
    ├── Placa ("Entrada")    ESP32      wallet 0xA1…11
    └── Placa ("Patio")      Arduino    wallet 0xB2…22
```

- **Conexión directa** (ESP32, ESP8266, Raspberry Pi): la placa habla por internet con su propio secreto.
- **Por cable** (Arduino Uno, Nano, Mega): un módulo Wi-Fi o una computadora le presta internet. La placa no guarda ningún secreto y aun así maneja su propia wallet completa: paga, cobra, lee contratos y firma.
- **Cualquier otro aparato o servidor**: si puede mandar un mensaje por internet, puede tener una wallet. El panel le da la dirección, su ruta, su clave y los mensajes listos para copiar.

## 5. Ejemplos

- **Una máquina que compra lo que le falta:** el kiosco consulta el precio de un repuesto y lo compra solo.
- **Una máquina que cobra y entrega:** la expendedora recibe el pago en su dirección y entrega el producto y un NFT.
- **Aparatos que se pagan entre sí:** un cargador le cobra a un robot; un sensor vende sus lecturas.
- **Objetos con premio:** un juguete o una escultura regala un NFT a quien lo encuentra.

## 6. Modelo de negocio

Un fijo mensual por placa, con un número de transacciones incluidas y créditos para quien se pase. En la red de prueba es gratis. Los cobros todavía no están programados.
