#!/usr/bin/env bash
# Production build of this checkout against the local synthetic backend (local-backend.sh) and local-auth.mjs.
#   tests/perf/local-frontend.sh [port]   (default 3100; rebuilds unless SKIP_BUILD=1)
set -euo pipefail
port="${1:-3100}"
backend="${BACKEND_DIR:-$HOME/repos/backend}"
export NEXT_PUBLIC_API_URL="${PERF_API:-http://127.0.0.1:8010}" API_URL="${PERF_API:-http://127.0.0.1:8010}"
export CATALOG_PREVIEW_TOKEN="$(cat "$backend/.local-catalog/preview-token")"
export NEXT_PUBLIC_SUPABASE_URL="${PERF_AUTH:-http://127.0.0.1:54399}" NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=local-perf
export NEXT_PUBLIC_PREP_ENABLED=true NEXT_PUBLIC_AI_ENABLED=true NEXT_PUBLIC_PRACTICE_ENABLED=true NEXT_TELEMETRY_DISABLED=1
[[ "${SKIP_BUILD:-}" == 1 ]] || { rm -rf .next/cache/fetch-cache; npx next build; }
exec npx next start -p "$port" -H 127.0.0.1
