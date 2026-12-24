# 07 · Diseño, menús y textos

## 1. La idea

"Electricidad" viene de *ēlektron*, ámbar en griego. Y el ámbar es lo que guardó intactas criaturas de hace millones de años. Una wallet hace lo mismo: guarda algo valioso dentro de una pieza que se puede tocar. De ahí sale todo: **piedra y ámbar**, con el robot T-Rex como protagonista.

La portada baja como una excavación: bosque, capas de tierra, piedra caliza y, al fondo, la llave de la wallet dentro del ámbar.

## 2. Un material para cada cosa

| Material | Se usa para | Clase |
| :--- | :--- | :--- |
| **Ámbar** | Lo que se toca y donde hay dinero: botón principal, pestaña activa, saldo | `btn-amber`, `amber-card` |
| **Piedra clara** | Lo que se lee: tarjetas, formularios | `slab-card`, `slab-quiet` |
| **Pizarra** | Menús y código | `slate`, `tabs`, `code`, `network` |
| **Objetos** | Qué es cada cosa, antes de leerla: placa, moneda, wallet, candado, máquina | `LiveThing`, `OnceThing`, `lib/art.ts` |
| **Escenas** | Qué hace la placa: ella a la izquierda, lo que se mueve en ámbar y quién lo recibe | `home/ActionScene` |
| **Verde** | Está vivo o confirmado; enlaces | `rex-deep`, `link` |
| **Óxido** | Solo peligro y errores | `btn-rust` |

- Los colores, texturas y clases están en `apps/web/src/app/globals.css`. No se inventan otros en las páginas.
- En el panel la textura es tenue: primero se lee.
- **Un dibujo tiene que explicar la acción sin leer el texto.** Si solo adorna, no va junto a una explicación.
- Ningún estado depende solo del color: siempre lleva palabra o ícono.
- Letras: Dela Gothic One en los títulos, Schibsted Grotesk en los textos, JetBrains Mono en direcciones y código.
- Imagen y palabra van juntas: un dibujo nunca queda sin su nombre al lado.
- El logo está en `docs/assets/logo-on-dark.svg` y `logo-on-light.svg`: el mismo emblema de siempre, con sus verdes fuertes y letras cortadas en ángulo como él. "ELECTRO" va en blanco y "REX" en verde. No se estira, no se cambia de color y se dibuja con `tools/art/logo.py`.
- Las fotos y su origen están en `apps/web/public/art/CREDITS.txt` y en `/credits`. Una imagen nueva entra solo con su licencia anotada.

## 3. Movimiento

El movimiento llama la atención, así que se usa para señalar algo. **Un protagonista por pantalla:** si todo se mueve, nada destaca.

| Dónde | Qué se mueve |
| :--- | :--- |
| Portada | Todo el recorrido, por turnos: el T-Rex que despierta, la película de la compra, las dos placas, cada acción y cada idea |
| Panel | Poco y corto: un objeto se mueve una vez al aparecer o al pasar el mouse, y una moneda avisa que llegó dinero |

- Todo pasa por `lib/motion.ts`. `useTurns` reparte los turnos solo entre lo que está a la vista, y `useLoop` se detiene fuera de pantalla.
- Las animaciones de CSS van dentro de `[data-motion="on"]`. Quien pide menos movimiento en su sistema, o toca `Pause motion`, ve lo mismo quieto y completo.
- En el panel nada se repite sin fin, salvo la señal de `Online`, y nada tapa ni retrasa un botón.
- Los objetos y la película se hacen con el taller de `tools/art`.

## 4. Recorrido de alguien nuevo

`Crear cuenta → Decir qué hace la placa → Verla funcionar → Conectarla → Cargar su wallet`

1. Al entrar por primera vez, el panel pregunta qué tiene que hacer la placa. Se puede escribir con palabras propias, elegir una idea lista o crear una placa vacía. El proyecto se crea solo.
2. Rex responde con una tarjeta: la escena 3D funcionando y un botón para crearla. Nada cambia hasta apretarlo.
3. La wallet existe desde ese momento y se abre `Machine`, con las piezas, los cables y el programa de **esa** placa ya completo. Una placa vacía abre en `Connect`.
4. La página avisa cuando la placa se conecta, sin recargar.
5. `Wallet` explica cómo cargarla y muestra cada acción apenas ocurre.

## 5. Menú

`Boards` · `Activity` · `Code` · `Help`. En el teléfono va abajo, al alcance del pulgar.

| Pantalla | Secciones | Para qué |
| :--- | :--- | :--- |
| Placa | `Wallet` · `Machine` · `Connect` · `Orders` · `Settings` | Dinero, qué hace, código, órdenes, y límites, secreto, pausa y borrado. Hasta que se conecta, abre en `Connect`. |
| Proyecto | `Boards` · `Create with code` · `Notifications` · `USB bridge` · `Approved contracts` | Una caja para las placas que van juntas. Todo menos `Boards` es opcional. |

- `Ask Rex` flota en todas las páginas del panel y sabe qué placa se está mirando. También aparece al lado de un pago que falló.
- La sección abierta va en la dirección (`?tab=wallet`), para que "atrás" y los enlaces funcionen.
- Aprobar contratos es opcional. Una wallet funciona desde que se crea, sin contrato propio.
- **La red se ve siempre.** Un interruptor (`NetworkSwitch`, clase `network`) muestra `Testnet` y `Mainnet` en la portada y en el panel: bajo el encabezado, junto al aviso de si el dinero es de prueba. La red en uso lleva un punto verde. La que el gateway todavía no abrió dice `Soon` y no se puede elegir: nunca se ofrece dinero real por adivinar. Sale de `GET /health`, así que se abre sola cuando el gateway la abre.
- Con dos redes abiertas, el panel muestra los proyectos y las placas de la red elegida, y lo nuevo se crea en ella. Al lado siempre dice si el dinero es de prueba o real.
- Las placas que guardan su propia llave (nivel 2) existen en la API, no en el panel.

## 6. Textos

- El panel está en inglés, con palabras comunes: *board*, *project*, *order*. Nada de `HMAC`, `nonce` ni `relayer`.
- Un botón dice lo que hace: `Create its wallet`, no `Submit`.
- Un error dice qué pasó y qué hacer.
- Lo que no se puede deshacer se pregunta una vez más. Una placa con saldo no se puede borrar.
- **Términos y privacidad.** Están en `/terms` y `/privacy`, enlazados desde el pie de la portada, el registro y `Help`. Sus textos viven en `apps/web/src/lib/legal.ts` y dicen lo que el servicio hace hoy: si el código guarda un dato nuevo o lo envía a otro lado, se cambian en el mismo commit.
- **Idiomas.** El inglés es el principal: es lo que trae la página y lo que se ve hasta que la persona elige otro con el interruptor `EN · ES · PT` (`LanguageSwitch`, en el encabezado público y junto al de red en el panel). Español y portugués de Brasil son secundarios; la elección se guarda en `localStorage` (`electrorex_lang`) y no se adivina por el navegador. Cada texto se traduce por su frase en inglés: `const t = useT(); t("Board name")`, o `<T>…</T>` en páginas del servidor y en frases con un enlace adentro (`lib/i18n.ts`). Los diccionarios están en `lib/locales/es.ts` y `pt.ts`, con las mismas claves (lo comprueba el typecheck); si falta una entrada se ve el inglés. No se traducen el código, los nombres propios (`Rex`, `Arbitrum`, `Testnet`…) ni lo que responde el servidor.

## 7. En el teléfono

- Todo funciona desde 360 px. Direcciones y secretos se parten en varias líneas o se acortan, siempre con botón de copiar.
- Lo que se toca mide al menos 36 px de alto; los botones principales, 44 px.
- El código se desplaza dentro de su caja, nunca la página.
