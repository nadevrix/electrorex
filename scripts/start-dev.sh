#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

echo "Starting Electrorex Gateway (port 4000) & Web Dashboard (port 3000)..."
trap 'kill 0' EXIT

pnpm --filter @electrorex/gateway dev &
pnpm --filter @electrorex/web dev &
wait
