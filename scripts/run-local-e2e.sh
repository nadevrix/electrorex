#!/usr/bin/env bash
set -euo pipefail

export PATH="$HOME/.local/bin:$HOME/.local/share/solana/install/active_release/bin:$PATH"
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

rm -rf /tmp/electrorex-ledger
mkdir -p /tmp/electrorex-ledger

cleanup() {
  echo "Cleaning up local validator and gateway..."
  jobs -p | xargs -r kill 2>/dev/null || true
}
trap cleanup EXIT

echo "Starting solana-test-validator..."
solana-test-validator --reset --ledger /tmp/electrorex-ledger --quiet &
for _ in $(seq 1 30); do
  if solana cluster-version --url http://127.0.0.1:8899 >/dev/null 2>&1; then
    break
  fi
  sleep 1
done

echo "Funding localnet wallet and deploying electrorex.so locally..."
solana airdrop 100 4MPgyCNzk8oLrnu6owGCMdFLgK7fHoRXkGfXuyeQJte9 --url http://127.0.0.1:8899 >/dev/null
solana program deploy target/deploy/electrorex.so \
  --program-id .secrets/electrorex-program-keypair.json \
  --keypair .secrets/devnet-deployer.json \
  --url http://127.0.0.1:8899

echo "Starting Electrorex Gateway against localnet..."
SOLANA_RPC_URL=http://127.0.0.1:8899 PORT=4010 \
  node apps/gateway/dist/index.js >/tmp/electrorex-gw.log 2>&1 &

for _ in $(seq 1 20); do
  if curl -sf http://127.0.0.1:4010/health >/dev/null; then
    break
  fi
  sleep 0.5
done

echo "Running E2E tests..."
GATEWAY_URL=http://127.0.0.1:4010 node scripts/e2e-test.mjs
