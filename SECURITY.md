# Security policy

Electrorex keeps the keys of the wallets of physical devices, so we take reports seriously.

## Supported versions

Only the `main` branch, which is what runs at https://electrorex.pages.dev. It works on **Arbitrum Sepolia, a test network**: there is no real money in it yet.

## Reporting a vulnerability

Please **do not open a public issue** for anything that could expose keys, let one account reach the boards of another, move funds, or drain the relayer.

Report it in private through [GitHub Security Advisories](https://github.com/nadevrix/electrorex/security/advisories/new), with:

1. The part affected (`contracts`, `gateway`, `web` or an SDK) and what an attacker gains.
2. The shortest steps that reproduce it, on Arbitrum Sepolia or on a local network (`pnpm dev:local`).
3. A fix, if you have one in mind.

We answer within a few days and credit you in the fix, unless you prefer otherwise.

## What is already known

These are limits of the current version, not reports we are waiting for. They are tracked in [docs/05](./docs/05-stack-tecnologico-y-roadmap.md) and must be closed before Arbitrum One is opened:

- The contracts have not been audited.
- `MASTER_KEY`, which encrypts the keys of the wallets, lives in the environment of the server and not in a key management service.
- The daily spending limit counts ETH, not tokens.
- Pausing a board is enforced by the gateway. The registry supports it on-chain, but the dashboard does not send it yet.
- There is no cap on boards per account or on gas per day, so the relayer holds only a small test balance.
