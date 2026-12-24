#!/usr/bin/env bash
# Publishes the gateway and the website in Cloudflare. The secrets are read from .secrets/cloudflare.env:
# DATABASE_URL, DATABASE_SSL, MASTER_KEY, SESSION_SECRET, RELAYER_PRIVATE_KEY, PLATFORM_OWNER_PRIVATE_KEY, and
# ANTHROPIC_API_KEY for the assistant.
#   pnpm deploy:cloudflare            everything
#   pnpm deploy:cloudflare --no-build with the website that is already in apps/web/out
set -euo pipefail
cd "$(dirname "$0")/.."
ROOT=$PWD
SECRETS=$ROOT/.secrets/cloudflare.env
WRANGLER=$ROOT/apps/cloudflare/node_modules/.bin/wrangler
export WRANGLER_SEND_METRICS=false WRANGLER_HIDE_BANNER=true NODE_OPTIONS="${NODE_OPTIONS:---max-old-space-size=1024}"
[ -f "$SECRETS" ] || { echo "Missing $SECRETS"; exit 1; }

[ "${1:-}" = "--no-build" ] || pnpm build:web
pnpm --filter @electrorex/gateway sdk-zips

echo "== Database"
(set -a; . "$SECRETS"; set +a; pnpm --filter @electrorex/gateway migrate)

echo "== Gateway"
(cd apps/cloudflare/gateway && "$WRANGLER" deploy --secrets-file "$SECRETS")

echo "== Website"
# --branch main is the main address; any other name makes a copy to try things in.
(cd apps/cloudflare/pages && "$WRANGLER" pages deploy --branch main --commit-dirty=true)
