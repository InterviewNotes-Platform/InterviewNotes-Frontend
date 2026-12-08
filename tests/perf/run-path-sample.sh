#!/usr/bin/env bash
# Low-volume local sample of the Lesson, Track and Prepare request paths. The backend, frontend, latency proxy and
# auth stand-in are the same synthetic local stack as run-local.sh; no hosted service or learner data is used.
#   tests/perf/run-path-sample.sh [out.json]
# Optional: PERF_RUNS=2 PERF_API_LATENCY_MS=280 PERF_AUTH_LATENCY_MS=75 PERF_PROFILES=desktop PERF_CONDITIONS=warm
set -euo pipefail
here="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
out="${1:-$HOME/perf-out/path-sample.json}"
"$here/run-local.sh" \
  "${PERF_API_LATENCY_MS:-280}" \
  "${PERF_AUTH_LATENCY_MS:-75}" \
  "$out" \
  --runs "${PERF_RUNS:-1}" \
  --profiles "${PERF_PROFILES:-desktop}" \
  --conditions "${PERF_CONDITIONS:-warm}" \
  --only track,lesson,lessonPremium,prepare
node "$here/summarize.mjs" "$out" --md
