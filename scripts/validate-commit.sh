#!/usr/bin/env bash
# Run the checks of Frontend CI on one exact commit, from a clean checkout, and print the evidence for a pull request.
# Usage: scripts/validate-commit.sh [commit]   (default: HEAD). Needs Node 22, npm and Playwright's Chromium.
set -euo pipefail

root="$(git rev-parse --show-toplevel)"
sha="$(git -C "$root" rev-parse --verify "${1:-HEAD}^{commit}")"
tree="$(git -C "$root" rev-parse "$sha^{tree}")"
work="$(mktemp -d)"
log="$(mktemp "${TMPDIR:-/tmp}/validate-frontend-${sha:0:12}.XXXXXX")"
result=FAIL
step=checkout

finish() {
  # Playwright keeps the error context, trace and screenshot of every failed or flaky test in test-results/.
  # They are the only evidence a load-dependent failure leaves behind, so they are preserved beside the log
  # before the throwaway checkout is deleted. The directory also collects routine screenshots some specs write
  # on every pass, so an archive is only kept when the run actually failed or retried a flaky test; a clean
  # pass archives nothing. If the archive cannot be written the loss is reported rather than hidden.
  artifacts=""
  artifacts_note=""
  wanted=""
  [ "$result" = PASS ] || wanted=1
  grep -qE '^[[:space:]]*[1-9][0-9]* flaky' "$log" 2>/dev/null && wanted=1
  if [ -n "$wanted" ] && [ -d "$work/repo/test-results" ] && [ -n "$(ls -A "$work/repo/test-results" 2>/dev/null)" ]; then
    artifacts="${log}.test-results.tar.gz"
    if ! tar -czf "$artifacts" -C "$work/repo" test-results 2>/dev/null; then
      artifacts=""
      artifacts_note="failure artifacts: NOT PRESERVED (archive could not be written); the evidence is lost with the throwaway checkout"
    fi
  fi
  git -C "$root" worktree remove --force "$work/repo" >/dev/null 2>&1 || true
  rm -rf "$work"
  printf '\nVALIDATION EVIDENCE\nrepository: frontend\ncommit: %s\ntree: %s\nresult: %s\n' "$sha" "$tree" "$result"
  [ "$result" = PASS ] || printf 'failed step: %s\n' "$step"
  grep -E '^[[:space:]]*(Test Files|Tests)[[:space:]]|^[[:space:]]+[0-9]+ (passed|failed|flaky|skipped|did not run)' "$log" || true
  [ -z "$artifacts" ] || printf 'failure artifacts: %s\n' "$artifacts"
  [ -z "$artifacts_note" ] || printf '%s\n' "$artifacts_note"
  printf 'log: %s\n' "$log"
}
trap finish EXIT

git -C "$root" worktree add --quiet --detach "$work/repo" "$sha"
cd "$work/repo"
# CI mode: Playwright starts its own servers and applies the same retries as the hosted run.
export CI=1 NO_COLOR=1 FORCE_COLOR=0
for command in "npm ci" "npx tsc --noEmit" "npm run lint" "npm run test:run" "npm run test:e2e -- --workers=2"; do
  step="$command"
  printf '\n== %s\n' "$command" | tee -a "$log"
  $command 2>&1 | tee -a "$log"
done
result=PASS
