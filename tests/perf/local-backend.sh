#!/usr/bin/env bash
# Serve the backend's synthetic local catalog (devtools/local_catalog, disposable PostgreSQL, real FastAPI) with the
# personal-preparation surfaces on and practice AI answered by the backend's deterministic fake provider.
# LOCAL ONLY: no hosted credential, provider key or learner data is used. Seed first: .devin/scripts/local-catalog.sh seed
#   BACKEND_DIR=~/repos/backend PORT=8010 tests/perf/local-backend.sh
set -euo pipefail
backend="${BACKEND_DIR:-$HOME/repos/backend}"
url="$("$backend/.devin/scripts/verify-disposable-postgres.sh" --print-url)"
cd "$backend"
DATABASE_URL="$url" CONTENT_ENVIRONMENT=local PORT="${PORT:-8010}" uv run python - <<'PY'
import os
from pathlib import Path
from devtools.local_catalog import runtime
base = runtime.environment
extra = {
    "PREP_ENABLED": "true",
    "CONTINUITY_ENABLED": "true",
    "PRACTICE_AI_ENABLED": "true",
    "AI_PRACTICE_LIVE_PROVIDERS": "false",
    "CORS_ORIGINS": "http://127.0.0.1:3100,http://localhost:3100",
}
runtime.environment = lambda url, workdir: {**base(url, workdir), **extra}
import uvicorn
workdir = Path(".local-catalog").resolve()
runtime.configure(os.environ["DATABASE_URL"], workdir)
from main import create_app
uvicorn.run(create_app(), host="127.0.0.1", port=int(os.environ["PORT"]), log_level="warning")
PY
