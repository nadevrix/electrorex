# Política de Seguridad (`Security Policy`)

Electrorex administra credenciales de hardware (`HMAC` / `ECDSA`) y llaves EVM custodiadas para dispositivos físicos. Agradecemos reportes responsables.

## Versiones Soportadas

- Rama `main` (**v2 · Arbitrum**) — Activamente mantenida.
- Rama `archive/solana-mvp` — Archivo histórico de solo lectura (sin mantenimiento).

## Cómo Reportar una Vulnerabilidad

**No** abras un Issue público para vulnerabilidades de seguridad críticas (exposición de llaves privadas, bypass de autenticación multi-tenant, robo de fondos o drenado de `Relayer`).

En su lugar, reporta de forma privada a través de **GitHub Security Advisories** en el repositorio oficial o contactando directamente al mantenedor del proyecto con:
1. Descripción del vector y módulo afectado (`contracts`, `gateway`, `sdk`).
2. Pasos mínimos reproducibles o prueba de concepto en testnet (`Arbitrum Sepolia`).
3. Impacto estimado y mitigación sugerida si aplica.
