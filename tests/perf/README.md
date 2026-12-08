# Browser performance harness (WS3)

Dev tools, not CI tests. They measure what a browser sees: document TTFB, FCP/LCP, hydration, first Mermaid diagram drawn,
long tasks (TBT), CLS, bytes by kind (HTML, RSC, JS, CSS, fonts), RSC requests and prefetches, API request count and
**waves** (requests that start after an earlier one ends), Supabase Auth calls, soft navigations and scripted Prepare
interactions. Query strings and answer/story ids are redacted before anything is written.

| File | Role |
| --- | --- |
| `browser-perf.mjs` | Drives Chromium (desktop; Pixel 5 at 4x CPU and Slow 4G) over a target; writes one JSON document |
| `summarize.mjs` | Median / p75 per cell (`--md` for a table); `--compare before.json after.json` for a before/after table |
| `EVIDENCE.md` | The measured evidence matrix, attribution, budgets and owner actions from these tools |
| `targets/production.json` | Signed-out production routes and soft navigations |
| `targets/local.json` | Local routes plus signed-in journeys (`journeys.mjs`) |
| `journeys.mjs` | Workspace, Story Bank, story create, answer create/open, autosave, question switch, AI draft (fake) |
| `local-backend.sh` | Real FastAPI backend on disposable Postgres with the synthetic catalog and the deterministic fake AI provider |
| `local-auth.mjs` | Loopback stand-in for Supabase `GET /auth/v1/user`, with optional latency and a call counter |
| `latency-proxy.mjs` | Loopback proxy adding a fixed per-request delay (preflights included) to model the hosted API |
| `local-frontend.sh` | `next build && next start` against those local services |
| `cookies.mjs` / `run-local.sh` | Synthetic session cookie; one local matrix at a given API/Auth latency |

No live AI provider, hosted credential, or hosted environment is used. Premium checks stay server-side; the synthetic
premium identity is a local JWT the local backend trusts.

## Run

```bash
# Production, signed out
node tests/perf/browser-perf.mjs --target tests/perf/targets/production.json --runs 5 --out ~/perf-out/production.json
node tests/perf/summarize.mjs ~/perf-out/production.json --md

# Local: disposable Postgres first (backend .devin/scripts), then
PORT=8012 tests/perf/local-backend.sh &          # backend
tests/perf/local-frontend.sh 3100 &              # frontend build + start
tests/perf/run-local.sh 280 75 ~/perf-out/local-L280.json --runs 5   # API +280 ms, Auth +75 ms

# Low-volume Lesson/Track/Prepare sample for integrator verification (1 warm desktop run by default)
tests/perf/run-path-sample.sh ~/perf-out/path-sample.json
```

The 280 ms / 75 ms model comes from measured production values: API TTFB 290–360 ms for small catalog reads minus about
60 ms of connection setup already paid in the browser, and Supabase Auth TTFB of 71–84 ms when warm.
