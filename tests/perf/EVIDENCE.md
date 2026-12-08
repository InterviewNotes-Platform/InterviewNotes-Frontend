# WS3 browser performance: evidence matrix, attribution and budgets

Measured 2026-12-03/04 with the harness in this directory (README.md). Baselines: frontend `dev` 878fff2, backend `dev` 26dab4c.
Production rows are https://interviewnotes.io signed out (no production credentials were available; beta returns 401, so no
authenticated production behaviour is claimed). Local rows are a production `next build` of this branch against the real
FastAPI backend on disposable PostgreSQL with the synthetic catalog, a loopback Auth stand-in, deterministic fake AI and a
latency proxy. 5 runs per cell, p50/p75. Desktop 1280×900 unthrottled; mobile Pixel 5, 4× CPU, 150 ms / 1.6 Mbps.

## 0. 2026-12-08 reader-page round-trip confirmation

Measured again with the compiled-artifact read model enabled (`CONTENT_ARTIFACTS_ENABLED=true`), disposable PostgreSQL,
the synthetic catalog, the latency proxy at +280 ms per API request and +75 ms per Auth request, 3 runs per cell. The
candidate serves the authorized item and its `/related` payload in one backend response; the frontend falls back to the
old ordered item → `/related` reads when that additive route is absent. p50 ms:

| Cell | Metric | Before | After | Change |
|---|---|---:|---:|---:|
| Lesson, desktop warm | TTFB | 613 | 331 | −282 (−46%) |
| Lesson, desktop warm | LCP | 656 | 380 | −276 (−42%) |
| Premium Lesson, desktop warm | TTFB | 607 | 318 | −290 (−48%) |
| Premium Lesson, desktop warm | LCP | 652 | 364 | −288 (−44%) |
| Lesson, mobile warm | TTFB | 612 | 318 | −294 (−48%) |
| Premium Lesson, mobile warm | TTFB | 609 | 312 | −297 (−49%) |
| Track, desktop warm | TTFB | 303 | 312 | +9 (+3%, run noise) |
| Prepare, desktop warm | TTFB | 88 | 89 | +1 (+1%, unchanged) |

The improvement is the removed serialized server-side catalog round trip. Track and Prepare did not use that read chain and
are controls here; their medians stayed within noise. Reproduce the low-volume check with `tests/perf/run-path-sample.sh`.

## 1. Network constants (measured from this VM against production)

| Constant | Value | Used for |
|---|---|---|
| API request after connection setup | 280–360 ms TTFB; backend Server-Timing ≈ 0.6 ms | L280 model: +280 ms per API request |
| CORS preflight (any request with `Authorization`) | ≈ 300 ms; `access-control-max-age: 600`, cached per exact URL | preflights pay the same 280 ms |
| Supabase Auth `GET /auth/v1/user` | ≈ 296 ms first, 71–84 ms warm | L280 model: +75 ms per Auth call |
| HTML caching | `private, no-cache, no-store`; Cloudflare `DYNAMIC` | every page view is a server render |

The backend computes in under a millisecond; nearly all the server-side time a user sees is network round trips, multiplied by how
many of them run one after another.

## 2. Why it feels slow when the backend is fast

The backend answers in about 0.6 ms (Server-Timing), but every user-visible wait is a chain of network round trips, plus browser
work on mobile. Each cause below was measured or reproduced; where a number comes from the local model it says so.

| # | Cause | Evidence | Cost | Owner |
|---|---|---|---|---|
| A1 | **Serial API waves in server rendering.** A Lesson renders after 3 serial API waves (6 requests), a Track after 2, a Problem after 1–2 waves of 10 requests. Each wave costs one production API round trip (≈ 280–360 ms) | local waterfalls (`apiWaves`); production TTFB lesson 446 ms warm-cache / 1018–1487 ms cold-cache for behavioral lesson and problem | lesson TTFB 1251 ms at L280 vs 51 ms at L0 | catalog item pages: other WS3 session ([PR #101](https://github.com/InterviewNotes-Platform/InterviewNotes-Frontend/pull/101)) |
| A2 | **Prepare server render waited for public title reads** before sending any HTML | `/prepare` TTFB 455 ms at L280 vs 24 ms at L0; all of it one awaited `loadItemTitles()` | **fixed here**: −290 ms TTFB/LCP | this PR |
| A3 | **Answer page awaited every collection's Lesson read**, then the browser read the answer only after hydration: two serial waves | waterfall: catalog reads, HTML, then `GET /me/prep/answers/:id` | **fixed here**: answer open −437 ms desktop, −366 ms mobile | this PR |
| A4 | **CORS preflight on every browser API call.** Each call carries `Authorization`, so the browser sends `OPTIONS` first (≈ one extra RTT); `max-age: 600` caches it per exact URL, so every new id or query string preflights again | production headers; local waterfalls show `OPTIONS` before each GET/POST | up to +1 RTT per client call wave (≈ 280–300 ms) | backend + frontend owner (decision: same-origin API proxy, or a simple-request token transport) |
| A5 | **Client-side gating waves in Prepare.** The workspace asks `/me/prep/features` first, then `/item-state/recent` and `/bookmarks` | waterfall; workspace ready 1591 ms at L280, 246 ms at L0 | 1 wave (≈ 575 ms with preflight) | needs owner decision: M2 contract asks features first (api-contract §15.9); reader chain is the other WS3 session's lane |
| A6 | **Auth calls on the critical path.** `proxy.ts` `getUser()` on every matched request, `useAuth` `getUser()` on hydration, `hasSession` on Prepare pages; supabase-js holds its auth lock across `getUser()`, so the first `getSession()` token read waits for it | auth stand-in counter; Header prefetches doubled it (below) | 1 Auth RTT (≈ 75 ms warm, ≈ 296 ms cold in production) per gated step | owner action: `getClaims()` in `proxy.ts` (auth-adjacent; not changed here) |
| A7 | **Header prefetches fired extra server renders.** The logo and Premium links were prefetched on every page, each one a full RSC render that re-ran `proxy.ts` `getUser()` | auth counter: `/` 4→2 calls, lesson 6→2, `/prepare` 7→3; RSC requests 2–4 → 0 per page | 3–5 requests and 2–4 Auth calls per page view, on a server that is already round-trip bound | **fixed here** |
| B1 | **Mobile main-thread cost on Lesson/Problem.** 938 KB JS (transfer) vs 325 KB on a Lesson without a diagram; TBT 1428–1465 ms on mobile cold | production: lesson/problem mobile cold TBT 1428/1465 ms vs behavioral lesson 278 ms | ≈ +1.1 s TBT, +0.7 s LCP on mobile | content/diagram owner (below) |
| B2 | **Mermaid.** Already loaded lazily, but a diagram near the fold loads the ≈ 420 KB transfer / 1.5 MB raw Mermaid chunk and runs it on the main thread during load | production chunk sizes; JS delta above | most of B1 | owner action: render diagrams to SVG at build/publish time |
| B3 | **RSC payload duplicated in HTML.** Inline flight data is 37–48 % of every page's HTML; a Problem page is 513 KB HTML of which 228 KB is flight | fresh production measurement (§4) | parse + hydrate cost on mobile | catalog lane (reduce props passed to client components) |
| C1 | **No shared HTML cache.** `private, no-store`, Cloudflare `DYNAMIC`: every view is a server render including the serial waves | production headers | all of A1 on every view | deferred behind the existing cache-governance gate (not reopened) |
| C2 | **Cold instance.** The first run after the local stack starts adds ≈ 290–310 ms on Track/Problem, one extra round trip (which side, frontend or API, is not separated locally) | "first run vs p50" column, §5 | one RTT per cold instance | hosting owner (keep-warm / min instances) |
| D1 | **Autosave 1.5 s debounce** dominates keystroke→"Saved" (2065 ms at L280) | journey timing | intended product behaviour | not changed |

## 3. Fixes in this PR, before/after (local L280 = production network constants)

Baseline `dev` 878fff2 vs this branch, same stack, 5 runs, p50 (ms).

| Surface | Metric | Profile | Before | After | Δ |
|---|---|---|---|---|---|
| `/prepare` | TTFB | desktop | 455 | 165 | −291 (−64 %) |
| `/prepare` | LCP | desktop | 516 | 224 | −292 (−57 %) |
| `/prepare` | LCP | mobile | 1280 | 808 | −472 (−37 %) |
| `/prepare` | hydrated | desktop | 590 | 297 | −293 (−50 %) |
| Prepare workspace | ready (Continue card + bookmarks) | desktop | 1875 | 1591 | −285 (−15 %) |
| Prepare workspace | ready | mobile | 3951 | 3725 | −226 (−6 %) |
| Answer open (reopen/edit) | editor ready | desktop | 1338 | 901 | −437 (−33 %) |
| Answer open | editor ready | mobile | 1590 | 1224 | −366 (−23 %) |
| Answer create | editor ready | desktop | 1762 | 1430 | −333 (−19 %) |
| Answer create | editor ready | mobile | 2174 | 1917 | −257 (−12 %) |
| Track (cold) | LCP | desktop | 836 | 736 | −100 (−12 %) |
| Every page | RSC prefetch requests | desktop | 2–6 | 0–2 | −2 to −4 |
| Every page | total requests | desktop | 22–38 | 18–33 | −3 to −5 |
| Story Bank, story create, autosave, question switch, AI draft, Lesson, Problem | all | both | — | — | within run-to-run noise (|Δ| ≤ 50 ms, or explained below) |

Noise checks: `knowledgeEntry` desktop cold showed +272 ms LCP in the full run; a re-run of that cell alone gave p50 748 ms
(baseline 740 ms), so it was server-side noise. AI draft desktop 52→64 ms is inside its own IQR (15 ms) plus one frame.

The first implementation streamed the answer page's catalog through `<Suspense>` + `use()`. It measured **+290 ms** on answer
create because React holds a revealed Suspense boundary back for up to 300 ms. The shipped version resolves the promise in an
effect (`useSettled`) and renders the loading state itself.

Security: the answer-page and Prepare reads are the same public Lesson/Problem list metadata the pages already passed to the
client; they are now passed as a promise instead of a resolved value, after the same `hasSession` redirect. No Premium body,
entitlement check, cache header or authorization path changed. The leak suite (`tests/e2e/leak`) passes.

## 4. Evidence matrix

p50/p75 ms, 5 runs. Prod = production signed out. L280 = this branch, local, production network constants. JS/HTML = KB
transferred; flight = inline RSC characters in the HTML (fresh production run, 1 sample, desktop cold).

### 4.1 Page loads, cold cache

| Surface | Env | Profile | TTFB | LCP | Hydrated | TBT | API req / waves | JS KB | HTML KB (flight chars) |
|---|---|---|---|---|---|---|---|---|---|
| Home | prod | desktop | 367/389 | 568/576 | 661/669 | 25 | 0 browser | 276 | 26 (87,815 of 201,567) |
| Home | prod | mobile | 284/293 | 1844/1896 | 2688/2698 | 370 | 0 | 272 | 26 |
| Home | L280 | desktop | 384/398 | 524/528 | 592/644 | 21 | 0 | 260 | 30 |
| Tracks | prod | desktop | 266/278 | 348/388 | 435/481 | 0 | 0 | 270 | 10 (23,004) |
| Track | prod | desktop | 302/340 | 436/460 | 500/522 | 0 | 0 | 280 | 15 (54,891) |
| Track | L280 | desktop | 669/677 | 736/744 | 806/818 | 0 | 6 / 2 (server) | — | — |
| Lesson (diagram) | prod | desktop | 446/469 | 564/588 | 640/682 | 125 | 0 | 938 | 26 (77,559) |
| Lesson (diagram) | prod | mobile | 694/721 | 2324/2344 | 3039/3053 | 1428 | 0 | 935 | 26 |
| Lesson (behavioral, no diagram) | prod | desktop | 1018/1108 | 1148/1244 | 1320/1322 | 0 | 0 | 325 | 31 (98,372) |
| Lesson (behavioral) | prod | mobile | 574/594 | 2052/2276 | 2882/3021 | 278 | 0 | 322 | 31 |
| Lesson | L280 | desktop | 1251/1253 | 1328/1328 | 1406/1447 | 0 | 6 / 3 (server) | — | — |
| Lesson | L280 | mobile | 1253/1258 | 2084/2120 | 3333/3356 | 178 | 6 / 3 | — | — |
| Problem | prod | desktop | 1487/1553 | 1624/1636 | 1706/1731 | 154 | 0 | 938 | 56 (228,470 of 513,083) |
| Problem | prod | mobile | 986/1005 | 2560/2640 | 3358/3406 | 1465 | 0 | 935 | 56 |
| Problem | L280 | desktop | 988/1015 | 1056/1116 | 1132/1180 | 0 | 10 / 1–2 | — | — |
| Knowledge entry | prod | desktop | 422/503 | 532/616 | 619/707 | 0 | 0 | 325 | 18 (42,867) |
| Pricing | prod | desktop | 77/191 | 184/312 | 231/350 | 0 | 0 | 270 | 9 (19,006) |
| `/prepare` signed out | prod | desktop | 417/509 | 476/576 | 600/664 | 0 | 0 | 276 | 7 (9,396) |
| `/prepare` signed in | L280 | desktop | 165/165 | 224/224 | 297/298 | 0 | 8 / 1 (browser) | 258 | 9 |
| `/prepare` signed in | L280 | mobile | 166/167 | 808/812 | 2112/2132 | 158 | 8 / 1 | 258 | 9 |

Local catalog content is synthetic (smaller bodies, no Mermaid), so local JS/TBT on Lesson/Problem is not comparable to
production; production rows carry the browser-cost evidence, local rows carry the round-trip structure.

### 4.2 Soft navigation (click → URL committed / content shown)

| Navigation | Env | Profile | URL | Content | RSC req |
|---|---|---|---|---|---|
| Home → Tracks | prod | desktop | 275/339 | 280/343 | 1 |
| Tracks → Track | prod | desktop | 301/319 | 304/322 | 1 |
| Track → Lesson | prod | desktop | 578/732 | 585/743 | 1 |
| Track → Lesson | prod | mobile | 1219/1236 | 1258/1267 | 1 |
| Track → Lesson | L280 | desktop | 1337/1339 | 1342/1345 | 1 |
| Prepare → Story Bank | L280 | desktop | 212/213 | 214/215 | 1 |

A soft navigation pays the same server-side serial waves as a full load (no prefetch is allowed on primary links), so
Track → Lesson is one server render of the Lesson.

### 4.3 Signed-in journeys (local only; fake Auth, fake AI)

| Journey | Metric | Desktop L280 | Mobile L280 | Desktop L0 | Dominant cost |
|---|---|---|---|---|---|
| Prepare workspace | ready (cards + bookmarks) | 1591/1605 | 3725/3752 | 246 | 2 browser waves (features → item-state), each with preflight |
| Story Bank | list ready | 992/1021 | 3026/3036 | 201 | after hydration: Auth `getUser` (78 ms) → preflight → `GET /me/prep/stories`; mobile hydration ≈ 2.0 s |
| Story create | click → form ready | 1407/1418 | 1724/1744 | 132 | preflight → POST, RSC navigation, then preflight → `GET /stories/:id`: 3 serial steps |
| Answer create | click → editor ready | 1430/1438 | 1917/1948 | 184 | POST + preflight, navigation, answer GET (now overlapped with catalog) |
| Answer open / edit | load → editor ready | 901/913 | 1224/1224 | 123 | Auth `getUser` → preflight → answer GET; the AI consent GET then runs serially after it (not in editor-ready) |
| Autosave | keystroke → "Saved" | 2065/2070 | 2081/2090 | 1504 | 1.5 s debounce + PATCH + preflight |
| Question switch | click → ready | 518/525 | 618/631 | 82 | RSC navigation (1 server render) |
| AI draft (fake provider) | click → preview | 64/75 | 232/255 | 100 | browser render only; provider time excluded |

No authenticated production measurement exists (no credentials). Authenticated production will add the real Supabase
cold call (≈ 296 ms) and real API cold starts on top of these rows.

## 5. Budgets derived from the evidence

Method: each budget is this branch's own distribution at L280: **p75 + 1.5 × IQR** (Tukey's upper fence, at least one 16 ms
frame), rounded up to 10 ms. A run beyond it is outside the measured noise, so it is a regression, not a guess about what
"fast" means. Structural budgets come from the request structure that produced the numbers: a change that adds a wave adds ≈
one production RTT (280–360 ms) whatever the fence says. "First run vs p50" is the cold-instance cost (C2) and is excluded
from the fence on purpose.

| Cell | Metric | Profile | p50 | p75 | IQR | Budget = p75 + 1.5·IQR (≥ +1 frame) | first run vs p50 |
|---|---|---|---|---|---|---|---|
| load home cold | lcp | desktop | 524 | 528 | 4 | 550 | +0 |
| load home cold | lcp | mobile | 1340 | 1356 | 28 | 1400 | +0 |
| load track cold | lcp | desktop | 736 | 744 | 12 | 770 | +288 |
| load track cold | lcp | mobile | 1528 | 1532 | 12 | 1550 | +288 |
| load lesson cold | lcp | desktop | 1328 | 1328 | 8 | 1350 | +0 |
| load lesson cold | lcp | mobile | 2084 | 2120 | 36 | 2180 | +36 |
| load problem cold | lcp | desktop | 1056 | 1116 | 60 | 1210 | -12 |
| load problem cold | lcp | mobile | 1800 | 1828 | 36 | 1890 | +308 |
| load prepare cold | lcp | desktop | 224 | 224 | 0 | 240 | +0 |
| load prepare cold | lcp | mobile | 808 | 812 | 44 | 880 | +4 |
| load prepare cold | hydrated | desktop | 297 | 298 | 14 | 320 | +1 |
| load prepare cold | hydrated | mobile | 2112 | 2132 | 38 | 2190 | +20 |
| journey workspace | readyMs | desktop | 1590 | 1605 | 17 | 1640 | -10 |
| journey workspace | readyMs | mobile | 3725 | 3752 | 58 | 3840 | -52 |
| journey storyBank | readyMs | desktop | 992 | 1021 | 30 | 1070 | -6 |
| journey storyBank | readyMs | mobile | 3026 | 3036 | 14 | 3060 | +10 |
| journey storyCreate | readyMs | desktop | 1407 | 1418 | 13 | 1440 | -4 |
| journey storyCreate | readyMs | mobile | 1724 | 1744 | 31 | 1790 | -19 |
| journey answerCreate | editorReadyMs | desktop | 1430 | 1438 | 12 | 1460 | +8 |
| journey answerCreate | editorReadyMs | mobile | 1917 | 1948 | 57 | 2040 | -25 |
| journey answerOpen | editorReadyMs | desktop | 901 | 913 | 20 | 950 | +33 |
| journey answerOpen | editorReadyMs | mobile | 1224 | 1224 | 9 | 1240 | -15 |
| journey autosave | keystrokeToStatusMs | desktop | 2065 | 2070 | 5 | 2090 | -0 |
| journey autosave | keystrokeToStatusMs | mobile | 2081 | 2090 | 10 | 2110 | -0 |
| journey questionSwitch | amazonReadyMs | desktop | 518 | 525 | 12 | 550 | +39 |
| journey questionSwitch | amazonReadyMs | mobile | 618 | 631 | 19 | 670 | +0 |
| journey aiDraft | clickToPreviewMs | desktop | 64 | 75 | 15 | 100 | +0 |
| journey aiDraft | clickToPreviewMs | mobile | 232 | 255 | 49 | 330 | +24 |

Structural budgets (any increase is a regression):

| Surface | Budget | Measured basis |
|---|---|---|
| Lesson server render | ≤ 3 serial API waves (≤ 2 once PR #101 lands) | `apiWaves` 3/3 |
| Track / Problem server render | ≤ 2 waves | 2/2, 1/2 |
| `/prepare`, answer page server render | 0 awaited catalog waves before HTML | this PR |
| Prepare workspace browser reads | ≤ 2 waves | features → item-state |
| Auth calls per page view (signed in) | ≤ 2 (proxy + `useAuth`); Prepare pages ≤ 3 (+ `hasSession`) | auth counter after this PR |
| RSC prefetch requests on page load | 0 for header/footer brand and Premium links; primary links stay unprefetched (spec rule) | this PR |
| Lesson/Problem JS transfer with no diagram in view | ≤ 325 KB (same template, behavioral Lesson) | production 322–325 KB |
| Mobile TBT, Lesson/Problem cold | ≤ 300 ms (behavioral Lesson 278 ms p50) once diagrams are pre-rendered; today 1428–1465 ms | production |
| Autosave keystroke → saved | debounce + 1 write RTT + 1 preflight (2065 ms at L280) | journey |

## 6. Remaining bottlenecks and owner actions

| # | Bottleneck | Expected gain (from the evidence) | Exact action | Owner |
|---|---|---|---|---|
| 1 | Mermaid parsed and executed in the browser on Lesson/Problem (B1/B2) | mobile TBT −1.1 s, LCP −0.3 to −0.7 s, JS −610 KB | Decide to render Mermaid to SVG at publish/build time (content pipeline), keep the client renderer only as a fallback | content + frontend owner |
| 2 | Lesson serial waves (A1) | −1 RTT TTFB (≈ −300 ms) | Review/decide the no-JS finding on [PR #101](https://github.com/InterviewNotes-Platform/InterviewNotes-Frontend/pull/101) | product owner, other WS3 session |
| 3 | CORS preflight per browser API call (A4) | up to −1 RTT per signed-in interaction (≈ −280 ms on workspace, Story Bank, answer open, autosave) | Choose: same-origin `/api` rewrite to the backend (one origin, no preflight), or keep cross-origin. Needs security review (cookies/CSRF, Premium paths unchanged) | backend + frontend owner, security review |
| 4 | `proxy.ts` `getUser()` network call on every matched request (A6) | −1 Auth RTT per server render and RSC navigation (75–296 ms) | Approve `getClaims()` (local JWT verification against JWKS) for `proxy.ts`; auth-adjacent, so owner review required | owner (auth) |
| 5 | Prepare workspace features → item-state gate (A5) | −1 wave (≈ −575 ms at L280) | Decide whether the features read may run in parallel with item-state reads (would request item-state routes with M2 off, against P7-D-032 / api-contract §15.9), or let the server render pass `item_state_available` | product owner |
| 6 | RSC flight duplicated in HTML: 37–48 %, Problem 228 K chars (B3) | parse/hydrate time on mobile | Audit which server data Problem/Lesson pass into client components; pass ids or rendered markup instead of full objects | catalog lane (other WS3 session) |
| 7 | Frontend/API cold start (C2) | ≈ −300 ms on first view per instance | Hosting decision on minimum instances / keep-warm; measure on beta with credentials | hosting owner |
| 8 | Authenticated production is unmeasured | — | Provide a beta test identity, then run `browser-perf.mjs` with the local journeys against beta | owner |
| 9 | Public shared HTML cache (C1) | removes server waves for public pages | Stays deferred behind the cache-governance gate; not reopened here | owner |

## 7. Reproduce

See `README.md`. Production: `node tests/perf/browser-perf.mjs --target tests/perf/targets/production.json --runs 5 --out
production.json`. Local: `tests/perf/local-backend.sh`, `tests/perf/local-frontend.sh`, then `tests/perf/run-local.sh 280 75
local-L280.json --runs 5`; compare two runs with `node tests/perf/summarize.mjs --compare before.json after.json`.
