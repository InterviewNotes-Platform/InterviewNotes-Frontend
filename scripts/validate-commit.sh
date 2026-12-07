#!/usr/bin/env bash
# Run the checks of Frontend CI on one exact commit, from a clean checkout, and print the evidence for a pull request.
# Usage: scripts/validate-commit.sh [commit]   (default: HEAD). Needs Node 22, npm and Playwright's Chromium.
set -euo pipefail

root="$(git rev-parse --show-toplevel)"
sha="$(git -C "$root" rev-parse --verify "${1:-HEAD}^{commit}")"
tree="$(git -C "$root" rev-parse "$sha^{tree}")"
work="$(mktemp -d)"
log="$(mktemp "${TMPDIR:-/tmp}/validate-frontend-${sha:0:12}.XXXXXX.log")"
result=FAIL
step=checkout

finish() {
  git -C "$root" worktree remove --force "$work/repo" >/dev/null 2>&1 || true
  rm -rf "$work"
  printf '\nVALIDATION EVIDENCE\nrepository: frontend\ncommit: %s\ntree: %s\nresult: %s\n' "$sha" "$tree" "$result"
  [ "$result" = PASS ] || printf 'failed step: %s\n' "$step"
  grep -E '^[[:space:]]*(Test Files|Tests)[[:space:]]|^[[:space:]]+[0-9]+ (passed|failed|flaky|skipped|did not run)' "$log" || true
  printf 'log: %s\n' "$log"
}
trap finish EXIT

git -C "$root" worktree add --quiet --detach "$work/repo" "$sha"
cd "$work/repo"
# CI mode: Playwright starts its own servers and applies the same retries as the hosted run.
export CI=1 NO_COLOR=1 FORCE_COLOR=0
for command in "npm ci" "npx tsc --noEmit" "npm run test:run" "npm run test:e2e -- --workers=2"; do
  step="$command"
  printf '\n== %s\n' "$command" | tee -a "$log"
  $command 2>&1 | tee -a "$log"
done
result=PASS
