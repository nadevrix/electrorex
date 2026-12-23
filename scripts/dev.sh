#!/usr/bin/env bash
# Runs the gateway (:4000) and the dashboard (:3000) together for local development.
# With no DATABASE_URL set, the gateway uses an embedded Postgres (PGlite) persisted in .data/pglite.
set -euo pipefail
cd "$(dirname "$0")/.."

if [ -f .env ]; then set -a; . ./.env; set +a; fi
export DATABASE_URL="${DATABASE_URL:-pglite://./.data/pglite}"
export NEXT_PUBLIC_GATEWAY_URL="${NEXT_PUBLIC_GATEWAY_URL:-http://localhost:4000}"
mkdir -p .data

[ -f contracts/abi/ElectrorexRegistry.json ] || pnpm build:contracts

pnpm --filter @electrorex/gateway dev &
GATEWAY_PID=$!
pnpm --filter @electrorex/web dev &
WEB_PID=$!
trap 'kill $GATEWAY_PID $WEB_PID 2>/dev/null || true' EXIT INT TERM

echo "Gateway:   http://localhost:4000/health"
echo "Dashboard: http://localhost:3000"
wait
