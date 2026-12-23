# Contribuir a Electrorex

¡Gracias por ayudar a construir **Electrorex**, la plataforma Open Source de Wallets EVM (`0x...`), datos inmutables y contratos inteligentes en **Arbitrum** para electrónica física!

---

## Arquitectura del Monorepo

- `contracts/` — Smart contracts en Solidity (`Hardhat` + `viem`, layout `src/` compatible con Foundry).
- `apps/gateway/` — Backend Fastify (Monolito modular en capas: `transport/` → `modules/` → `chain/` → `infra/`).
- `apps/web/` — Panel Next.js App Router (mobile-first desde `360px`).
- `packages/` — SDKs ligeros para hardware (`sdk-arduino`, `sdk-python`, `sdk-ts`, `bridge-node`).
- `docs/` — Especificación técnica viva (`01` a `07`).

---

## Reglas para Pull Requests

1. **Documentación primero:** Si cambias un esquema de DB, endpoint o flujo de protocolo, actualiza el documento correspondiente en `docs/` antes o en el mismo PR.
2. **Cero secretos o builds en Git:** Nunca subas `.env`, llaves privadas (`0x...`), API keys (Render, Neon, Alchemy) ni carpetas `dist/`, `.next/` o `artifacts/`.
3. **Mensajes de commit convencionales:** Usa prefijos claros como `feat(gateway):`, `fix(web):`, `feat(contracts):`, `docs:`, `chore:`.
4. **Tests obligatorios:** Antes de abrir PR, verifica que compilen y pasen los tests locales:
   ```bash
   pnpm install
   pnpm --filter @electrorex/contracts test
   pnpm --filter @electrorex/gateway test
   pnpm build
   ```
