# 07 · Identidad Visual, UI Mobile-First, Panel Ampliado y Assets (`Electrorex v2`)

Este documento define la estética oficial de **Electrorex v2**, conservando su identidad institucional limpia (`#F3F4F2` + verde selva del logo oficial) mientras corrige los errores de vista móvil, amplia el panel principal con métricas precisas y renueva los ejemplos e imágenes.

---

## 1. Logo y Paleta Oficial (Se Mantiene la Marca)

- **Activos base:** [electrorex-logo-light.png](./assets/electrorex-logo-light.png), [electrorex-logo-dark.png](./assets/electrorex-logo-dark.png), [electrorex-emblem.png](./assets/electrorex-emblem.png).
- **Paleta:**
  - `--bg-canvas`: `#F3F4F2` | `--bg-surface`: `#FFFFFF` | `--bg-subtle`: `#EAECE8`
  - `--text-primary`: `#111814` | `--text-secondary`: `#4A5D53`
  - `--rex-green`: `#2CA866` | `--rex-green-bright`: `#37AD6B` | `--rex-green-deep`: `#19724F` | `--rex-mint`: `#D9EFE2`

---

## 2. Correcciones Obligatorias de Responsividad (Celular 360px+)

En la v1 existían quiebres en pantallas móviles por cadenas largas (`serverKey`, hashes de tx, direcciones) y contenedores sin control de desborde. En v2 es **regla estricta**:

1. **Nunca `shrink-0` ni ancho rígido en llaves/hashes:** Toda dirección `0x...`, `route`, `srv_live_...` y `tx_hash` debe vivir en contenedores con `min-w-0 flex-1` y formato truncado legible + botón copiar, o `break-all` controlado.
2. **Encabezados y botones apilables:** En `< 640px`, los headers de página, formularios de acción y barras de filtros pasan a columna limpia con botones de ancho completo y área táctil mínima de `44px`.
3. **Tablas como tarjetas en móvil:** En pantallas estrechas, los listados de eventos, API keys y webhooks se muestran como tarjetas apiladas con etiquetas claras y cero scroll horizontal roto de toda la página.
4. **Cero texto duro desactualizado:** Eliminar etiquetas fijas incorrectas (como `"Devnet"`, `"0 SOL"`, `"CocaCola · 2 Bs"`). Cada dato en pantalla debe corresponder exactamente al estado real devuelto por el backend y la red Arbitrum activa.

---

## 3. Panel Principal Ampliado (`/dashboard`)

El dashboard pasa de ser solo una lista simple de servidores a un **Centro de Operaciones Claro y Preciso**:

1. **KPIs Reales en Cabecera:**
   - Servidores activos (clientes)
   - Nodos `SP` registrados y cuántos están `Online` ahora mismo
   - Transacciones confirmadas en **Arbitrum** (24h / total) y tasa de éxito
   - Red activa y contratos vinculados
2. **Resumen Operativo + Actividad Reciente Global:**
   - Últimos eventos on-chain de todos los servidores con enlace directo a **Arbiscan**, estado exacto (`TX_CONFIRMED`, `QUEUED`, `FAILED`) y acceso rápido al Servidor/SP correspondiente.
   - Indicador claro de uso/cuota del plan (ej. eventos incluidos en el mes) para evitar sorpresas de gas.
3. **Navegación Limpia:**
   - `Resumen y Servidores` | `Actividad Arbitrum` | `Librerías y SDKs` | *(y dentro de cada Servidor: `Nodos SP`, `Contratos`, `Eventos`, `API Keys`, `Webhooks`, `SDKs`)*.

---

## 4. Renovación de Landing (`/`) e Imágenes Coherentes

Se eliminan los textos confusos de `"CocaCola · 2 Bs"` y la ilustración plana 2D anterior (`asset-case-cow.png`), reemplazándolos por **casos de uso universales** explicados con precisión técnica y un set visual 100% coherente en **3D minimalista mate** (carbón + verde esmeralda sobre `#F3F4F2`):

| Pieza | Qué debe comunicar | Ubicación |
| :--- | :--- | :--- |
| **1. Hero Principal (`asset-hero-electrorex.png`)** | Identidad Electrorex renovada: núcleo de hardware criptográfico / emblema Electrorex con trazas PCB limpias sobre `#F3F4F2`, comunicando **"Wallets y Contratos en Arbitrum para Electrónica Física"**. | Columna derecha del Hero (`/`) |
| **2. Diagrama de Arquitectura (`asset-flow-hardware-arbitrum.png`)** | Microcontrolador (`ESP32` / `ESP8266`) → Nube Electrorex (Gateway + Relayer `0 ETH`) → Bloque **Arbitrum**, en perspectiva isométrica limpia sin texto ilegible dentro de la imagen. | Sección "¿Cómo funciona?" (`/`) |
| **3. Caso A (`asset-case-vending-machine.png`)** | **Máquinas Autónomas y Monederos Físicos:** Máquina expendedora / dispensador inteligente enviando ventas físicas verificadas en Arbitrum (auditoría inmutable en tiempo real + API/Webhook para el ERP del cliente). | Tarjeta Caso de Uso 1 (`/`) |
| **4. Caso B (`asset-case-industrial-node.png`)** | **Telemetría, Energía e Industria:** Estación/nodo industrial IoT con sensores enviando lecturas diarias certificadas y ejecutando Smart Contracts propios en Arbitrum con `0 ETH` en la placa. | Tarjeta Caso de Uso 2 (`/`) |

---

## 5. Bloque Público de Fase Testnet y Donaciones Comunitarias (`/`, `/dashboard`)

- Tanto la landing (`/`) como el panel (`/dashboard`) muestran claramente que la etapa inicial opera en **Arbitrum Sepolia (Testnet gratuita `$0`)**.
- Se expone una tarjeta transparente de **Donaciones Comunitarias** con:
  - Dirección pública EVM de tesorería comunitaria: `0xD2F6a66422f148B1a48408276D05DDDa603AaCFB` (`break-all`, botón accesible de copia y enlace de verificación en **Arbiscan**).
  - Desglose mínimo real sin métricas inventadas: `$7/mes` para Gateway 24/7 (`Render Starter` sin suspensión de WebSockets) + reserva `ETH` para el futuro Relayer de **Arbitrum One**.
