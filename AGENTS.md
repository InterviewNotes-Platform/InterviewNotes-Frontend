<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# Frontend design policy (permanent, owner-approved 2026-11-27)

Canonical source: `specs/agent-tooling/frontend-design-policy.md`. Summary:

- **Refero MCP first.** Before any visual decision (pages, components, visual fixes, navigation,
  forms, dialogs, React Flow practice UI, responsive layouts, loading/empty/error/success states,
  auth, onboarding, subscription), research real product interfaces with Refero MCP. Pick references
  that solve the UX problem, then adapt them to the existing InterviewNotes typography, spacing,
  colours and components. Never copy a reference wholesale.
  Refero runs in Devin cloud sessions via the organization's `refero` MCP plugin (no local key).
- **Reuse existing components** (`src/components/ui`, the shared shell) wherever possible.
- **Validate the rendered UI with Playwright MCP** at 390, 768 and 1440 px, light and dark, including
  keyboard navigation and accessibility. Fix findings before calling the task done.
- **Quality bar:** premium technical education platform, not a generic SaaS template. No unnecessary
  gradients, extra cards, decoration, inconsistent spacing, oversized headings or animation.
- **Non-visual changes** (API, state, logic-only fixes): brief Refero check, no unrelated UI edits.
- **Evidence for visual changes** in the PR: Refero references used (screen/flow IDs or URLs) and what
  was adapted; Playwright screenshots per viewport and theme; a11y and keyboard findings.
- **Never claim Refero was used if the MCP was unavailable.** Report the blocker instead.

# Validation and merging

GitHub Actions does **not** run for a feature branch or a pull request into `dev`. A missing check is expected and is
not a pass; the evidence below replaces it.

- Before opening a PR, run on the committed head: `scripts/validate-commit.sh <sha>` (clean checkout, `npm ci`,
  `npx tsc --noEmit`, `npm run test:run`, `npm run test:e2e -- --workers=2`). Put its `VALIDATION EVIDENCE` block in the PR.
- Every merge into `dev` needs, for the same PR head SHA: passing evidence, an independent review (Devin Review plus
  the reviewer your task requires; the author's own check does not count), and the integrator's own validation of the
  exact merge candidate (that head merged into current `dev`), recording commits, tree, commands, results and skips. A
  new commit voids all three; a `dev` that moved voids the integrator's run.
- Merge with `gh pr merge <n> --merge --match-head-commit <sha>`, only if your role may merge into `dev`.
- Hosted CI runs on PRs into `main`. Only the owner authorizes a release, merges into `main` or dispatches a hosted
  run. Release evidence is the hosted `pull_request` run into `main`; a manual run never counts.
- Do not add a workflow, trigger or push whose purpose is to obtain a hosted run. Never use `[skip ci]`, and never
  weaken, skip or delete a test to make a run pass. Report a run that cannot start as unvalidated.
