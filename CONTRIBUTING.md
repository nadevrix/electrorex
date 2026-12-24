# Contributing to Electrorex

Thank you for helping. Electrorex gives every microcontroller its own wallet on Arbitrum; the short tour of the idea and of the words we use is in [AGENTS.md](./AGENTS.md) (in Spanish, like the design documents in `docs/`).

## Where things are

| Folder | What it is |
| :--- | :--- |
| `contracts/` | Solidity 0.8.28 with Hardhat 3 and viem: the account of each board and the rules of its owner |
| `apps/gateway/` | The backend. Layers: `transport/` → `modules/` → `chain/` → `infra/`, plus `assistant/` and `machine/` for Rex |
| `apps/web/` | The website and the dashboard: Next.js, exported as plain files |
| `apps/cloudflare/` | What runs the gateway and the website on Cloudflare |
| `packages/` | The SDK of the board in Arduino, Python and TypeScript, and the USB bridge |
| `docs/` | The specification. English: hardware protocol and REST API. Spanish: design documents |

## Before you open a pull request

You need Node.js 22.13 or newer and pnpm 10 or newer. Nothing else: the tests bring their own database and their own local network.

```bash
pnpm install
pnpm typecheck
pnpm test          # contracts, SDK and gateway
pnpm test:python
pnpm test:e2e      # a board buys, pays and signs on a local network
pnpm build
```

The same commands run on every pull request (`.github/workflows/ci.yml`).

## Rules

1. **Documentation first.** A change to the protocol, the database or an endpoint is written in `docs/` in the same pull request. If the code and the document disagree, one of them is wrong.
2. **No secrets and nothing generated in Git.** No `.env`, keys, API keys, `dist/`, `.next/` or `artifacts/`.
3. **Only real data on screen.** The dashboard never pretends that a payment happened.
4. **Errors in plain words:** what happened and what to do next.
5. **Every screen works from 360 px wide.**
6. **A fix comes with the test that would have caught it.**

## Commits

One change per commit, written as what the project does after it, in the imperative: `Open a network only when it is named and its contracts are deployed`. A prefix for the area (`gateway:`, `web:`, `contracts:`, `docs:`) is welcome when it helps.

## Security

Do not open a public issue for a vulnerability. See [SECURITY.md](./SECURITY.md).
