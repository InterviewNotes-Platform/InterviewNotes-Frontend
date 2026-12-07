#!/usr/bin/env bash
# One local matrix at a modeled latency: (re)starts latency-proxy.mjs on :8010 (-> backend :8012) and local-auth.mjs on :54399,
# then runs browser-perf.mjs signed in as the synthetic premium identity. The frontend (local-frontend.sh) and backend
# (PORT=8012 local-backend.sh) must already be up.
#   tests/perf/run-local.sh <api-latency-ms> <auth-latency-ms> <out.json> [browser-perf args...]
set -euo pipefail
api_ms="$1" auth_ms="$2" out="$3"; shift 3
here="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
# Stops a previous run's helper on the port; refuses to touch any other listener.
free_port() {
  local pid; pid="$(ss -ltnpH "sport = :$1" | grep -o 'pid=[0-9]*' | head -1 | cut -d= -f2 || true)"
  [[ -n "$pid" ]] || return 0
  if ! tr '\0' ' ' < "/proc/$pid/cmdline" | grep -q "$2"; then echo "port $1 is held by another process (pid $pid)" >&2; exit 1; fi
  kill "$pid"; sleep 0.5
}
free_port 8010 latency-proxy.mjs; free_port 54399 local-auth.mjs
token="${PERF_TOKEN_FILE:-$HOME/perf-out/premium.jwt}"
backend="${PERF_BACKEND_DIR:-$HOME/repos/backend}"
jwks="$(cd "$backend" && uv run --quiet python -c "import json; from pathlib import Path; from devtools.local_catalog.identities import jwks; print(json.dumps(jwks(Path('.local-catalog').resolve())))")"
PERF_PROXY_PORT=8010 PERF_PROXY_TARGET=http://127.0.0.1:8012 PERF_PROXY_LATENCY_MS="$api_ms" node "$here/latency-proxy.mjs" &
PERF_AUTH_PORT=54399 PERF_AUTH_LATENCY_MS="$auth_ms" PERF_AUTH_JWKS="$jwks" node "$here/local-auth.mjs" &
sleep 1
# Synthetic tokens from the backend's local catalog last an hour by default, shorter than a full matrix: mint one for 8 h.
(cd "$backend" && uv run --quiet python -c "from pathlib import Path; from devtools.local_catalog.identities import token; print(token(Path('.local-catalog').resolve(), '${PERF_IDENTITY:-premium}', ttl=28800))") > "$token.new"
mv "$token.new" "$token"
PERF_COOKIES="$(node "$here/cookies.mjs" "$token" "${PERF_BASE:-http://127.0.0.1:3100}")" node "$here/browser-perf.mjs" --target "${PERF_TARGET:-$here/targets/local.json}" --out "$out" "$@"
