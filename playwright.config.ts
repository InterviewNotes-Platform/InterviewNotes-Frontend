import { defineConfig, devices } from "@playwright/test";
import {
    BILLING_API_ORIGIN,
    BILLING_API_PORT,
    COLD_API_ORIGIN,
    COLD_API_PORT,
    COLD_PORT,
    EMPTY_ORIGIN,
    EMPTY_PORT,
    EMPTY_TOKEN,
    FAULT_API_ORIGIN,
    FAULT_API_PORT,
    FAULT_ORIGIN,
    INVALIDATION_API_ORIGIN,
    INVALIDATION_API_PORT,
    INVALIDATION_PORT,
    FAULT_PORT,
    FAKE_API_ORIGIN,
    FAKE_API_PORT,
    FAKE_AUTH_ORIGIN,
    FAKE_AUTH_PORT,
    ITEM_API_ORIGIN,
    ITEM_API_PORT,
    ISOLATED_API_ORIGIN,
    ISOLATED_API_PORT,
    ISOLATED_ORIGIN,
    ISOLATED_PORT,
    JOURNEY_API_ORIGIN,
    JOURNEY_API_PORT,
    JOURNEY_ORIGIN,
    JOURNEY_PORT,
    LESSON_API_ORIGIN,
    LESSON_API_PORT,
    LESSON_ORIGIN,
    LESSON_PORT,
    LESSON_PREVIEW_ORIGIN,
    LESSON_PREVIEW_PORT,
    LESSON_PREVIEW_TOKEN,
    PREVIEW_API_ORIGIN,
    PURGE_SECRET,
    PREVIEW_API_PORT,
    PREVIEW_DIST,
    PREVIEW_ORIGIN,
    PREVIEW_PORT,
    PREVIEW_TOKEN,
    PURCHASE_BILLING_API_ORIGIN,
    PURCHASE_BILLING_API_PORT,
    PURCHASE_CATALOG_ORIGIN,
    PURCHASE_CATALOG_PORT,
    PURCHASE_DIST,
    PURCHASE_ORIGIN,
    PURCHASE_PORT,
    READER_CATALOG_ORIGIN,
    READER_CATALOG_PORT,
    READER_DIST,
    READER_ORIGIN,
    READER_PORT,
    B1_DIST,
    B1_ORIGIN,
    B1_PORT,
    REJECTED_ORIGIN,
    REJECTED_PORT,
    STARTING_API_ORIGIN,
    STARTING_API_PORT,
    STARTING_PORT,
    REJECTED_TOKEN,
} from "./tests/e2e/catalog/harness";
import { PREPARE_API_ORIGIN, PREPARE_API_PORT, PREPARE_ORIGIN, PREPARE_PORT } from "./tests/e2e/prepare/ports";

const PORT = 3100;
const baseURL = `http://localhost:${PORT}`;

export default defineConfig({
    testDir: "./tests/e2e",
    retries: process.env.CI ? 2 : 0,
    reporter: process.env.CI ? "github" : "list",
    use: {
        baseURL,
        trace: "on-first-retry",
        screenshot: "only-on-failure",
    },
    projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
    webServer: [
        {
            // Synthetic catalog/content API and Supabase Auth, so no test reaches a real service.
            command: `node tests/e2e/catalog/fake-api.mjs ${FAKE_API_PORT} ${FAKE_AUTH_PORT}`,
            url: `${FAKE_API_ORIGIN}/health`,
            reuseExistingServer: !process.env.CI,
        },
        {
            // Browser-facing account/billing double: unlike API_URL, NEXT_PUBLIC_API_URL is intentionally callable by the browser.
            command: `node tests/e2e/catalog/fake-api.mjs ${BILLING_API_PORT}`,
            url: `${BILLING_API_ORIGIN}/health`,
            reuseExistingServer: !process.env.CI,
        },
        {
            // A production build: Next disables Link prefetching in dev, and leak checks must see what users get.
            // The data cache outlives builds, so it is cleared to keep each run independent of the last.
            command: `rm -rf .next/cache/fetch-cache && npx next build && npx next start -p ${PORT}`,
            url: `${baseURL}/login`,
            reuseExistingServer: !process.env.CI,
            timeout: 300_000,
            env: {
                API_URL: FAKE_API_ORIGIN,
                NEXT_PUBLIC_API_URL: BILLING_API_ORIGIN,
                // Production holds no preview credential, whatever the machine's shell or .env.local carries.
                CATALOG_PREVIEW_TOKEN: "",
                NEXT_PUBLIC_SUPABASE_URL: FAKE_AUTH_ORIGIN,
                NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "e2e-publishable-key",
                NEXT_TELEMETRY_DISABLED: "1",
                SNAPSHOT_PURGE_SECRET: PURGE_SECRET,
            },
        },
        {
            // A private API double: only home.spec.ts reads its /catalog log, so the log belongs to one test.
            command: `node tests/e2e/catalog/fake-api.mjs ${ISOLATED_API_PORT}`,
            url: `${ISOLATED_API_ORIGIN}/health`,
            reuseExistingServer: !process.env.CI,
            env: { FAKE_API_FREE_CHAPTER: "free" },
        },
        {
            // The production build above, served again with `API_URL` pointing at that private double.
            command: `npx next start -p ${ISOLATED_PORT}`,
            url: `${ISOLATED_ORIGIN}/login`,
            reuseExistingServer: !process.env.CI,
            env: {
                API_URL: ISOLATED_API_ORIGIN,
                CATALOG_PREVIEW_TOKEN: "",
                NEXT_PUBLIC_SUPABASE_URL: FAKE_AUTH_ORIGIN,
                NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "e2e-publishable-key",
                NEXT_TELEMETRY_DISABLED: "1",
                SNAPSHOT_PURGE_SECRET: PURGE_SECRET,
            },
        },
        {
            // A private double for one test that needs a cold Data Cache and a count of the reads that fill it (home.spec.ts).
            command: `node tests/e2e/catalog/fake-api.mjs ${COLD_API_PORT}`,
            url: `${COLD_API_ORIGIN}/health`,
            reuseExistingServer: !process.env.CI,
        },
        {
            // The production build above, served again with `API_URL` at that double. Nothing else reads it, so its cache is cold.
            command: `npx next start -p ${COLD_PORT}`,
            url: `http://localhost:${COLD_PORT}/login`,
            reuseExistingServer: !process.env.CI,
            env: {
                API_URL: COLD_API_ORIGIN,
                CATALOG_PREVIEW_TOKEN: "",
                NEXT_PUBLIC_SUPABASE_URL: FAKE_AUTH_ORIGIN,
                NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "e2e-publishable-key",
                NEXT_TELEMETRY_DISABLED: "1",
                SNAPSHOT_PURGE_SECRET: PURGE_SECRET,
            },
        },
        {
            // A private double that item-cold-start.spec.ts slows down, as a starting free-tier API would be.
            command: `node tests/e2e/catalog/fake-api.mjs ${STARTING_API_PORT}`,
            url: `${STARTING_API_ORIGIN}/health`,
            reuseExistingServer: !process.env.CI,
        },
        {
            // The production build above, served again with `API_URL` at that double.
            command: `npx next start -p ${STARTING_PORT}`,
            url: `http://localhost:${STARTING_PORT}/login`,
            reuseExistingServer: !process.env.CI,
            env: {
                API_URL: STARTING_API_ORIGIN,
                // Every request probes the double, so each test sets the API's state afresh.
                API_WAKE_FRESH_MS: "0",
                CATALOG_PREVIEW_TOKEN: "",
                NEXT_PUBLIC_SUPABASE_URL: FAKE_AUTH_ORIGIN,
                NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "e2e-publishable-key",
                NEXT_TELEMETRY_DISABLED: "1",
                SNAPSHOT_PURGE_SECRET: PURGE_SECRET,
            },
        },
        {
            // A second private double knowing the free chapter, so the journeys can open it without adding to the log above.
            command: `node tests/e2e/catalog/fake-api.mjs ${JOURNEY_API_PORT}`,
            url: `${JOURNEY_API_ORIGIN}/health`,
            reuseExistingServer: !process.env.CI,
            env: { FAKE_API_FREE_CHAPTER: "free" },
        },
        {
            // The production build above, served again with `API_URL` pointing at that double.
            command: `npx next start -p ${JOURNEY_PORT}`,
            url: `${JOURNEY_ORIGIN}/login`,
            reuseExistingServer: !process.env.CI,
            env: {
                API_URL: JOURNEY_API_ORIGIN,
                CATALOG_PREVIEW_TOKEN: "",
                NEXT_PUBLIC_SUPABASE_URL: FAKE_AUTH_ORIGIN,
                NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "e2e-publishable-key",
                NEXT_TELEMETRY_DISABLED: "1",
                SNAPSHOT_PURGE_SECRET: PURGE_SECRET,
            },
        },
        {
            // The preview API double: /catalog answers only the holder of the preview credential (backend D9).
            command: `node tests/e2e/catalog/fake-api.mjs ${PREVIEW_API_PORT}`,
            url: `${PREVIEW_API_ORIGIN}/health`,
            reuseExistingServer: !process.env.CI,
            env: { FAKE_API_PREVIEW_TOKEN: PREVIEW_TOKEN, FAKE_API_EXTRA_PREVIEW_TOKENS: LESSON_PREVIEW_TOKEN, FAKE_API_EMPTY_TOKEN: EMPTY_TOKEN, FAKE_API_FREE_CHAPTER: "premium" },
        },
        {
            // The preview deployment: its own build, with the synthetic credential present while it is built.
            command: `rm -rf ${PREVIEW_DIST}/cache/fetch-cache && npx next build && npx next start -p ${PREVIEW_PORT}`,
            url: `${PREVIEW_ORIGIN}/login`,
            reuseExistingServer: !process.env.CI,
            timeout: 300_000,
            env: {
                NEXT_DIST_DIR: PREVIEW_DIST,
                API_URL: PREVIEW_API_ORIGIN,
                CATALOG_PREVIEW_TOKEN: PREVIEW_TOKEN,
                NEXT_PUBLIC_SUPABASE_URL: FAKE_AUTH_ORIGIN,
                NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "e2e-publishable-key",
                NEXT_TELEMETRY_DISABLED: "1",
                SNAPSHOT_PURGE_SECRET: PURGE_SECRET,
            },
        },
        {
            // The preview build again, but holding a credential the preview API rejects.
            command: `npx next start -p ${REJECTED_PORT}`,
            url: `${REJECTED_ORIGIN}/login`,
            reuseExistingServer: !process.env.CI,
            env: {
                NEXT_DIST_DIR: PREVIEW_DIST,
                API_URL: PREVIEW_API_ORIGIN,
                CATALOG_PREVIEW_TOKEN: REJECTED_TOKEN,
                NEXT_PUBLIC_SUPABASE_URL: FAKE_AUTH_ORIGIN,
                NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "e2e-publishable-key",
                NEXT_TELEMETRY_DISABLED: "1",
                SNAPSHOT_PURGE_SECRET: PURGE_SECRET,
            },
        },
        {
            // The preview build once more, against a catalog that is reachable but has published nothing.
            command: `npx next start -p ${EMPTY_PORT}`,
            url: `${EMPTY_ORIGIN}/login`,
            reuseExistingServer: !process.env.CI,
            env: {
                NEXT_DIST_DIR: PREVIEW_DIST,
                API_URL: PREVIEW_API_ORIGIN,
                CATALOG_PREVIEW_TOKEN: EMPTY_TOKEN,
                NEXT_PUBLIC_SUPABASE_URL: FAKE_AUTH_ORIGIN,
                NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "e2e-publishable-key",
                NEXT_TELEMETRY_DISABLED: "1",
                SNAPSHOT_PURGE_SECRET: PURGE_SECRET,
            },
        },
        {
            // A private API double for lesson.spec.ts, whose server-read counts must not answer for other specs running beside it.
            command: `node tests/e2e/catalog/fake-api.mjs ${LESSON_API_PORT}`,
            url: `${LESSON_API_ORIGIN}/health`,
            reuseExistingServer: !process.env.CI,
        },
        {
            // The production build above, served again with `API_URL` at that private double.
            command: `npx next start -p ${LESSON_PORT}`,
            url: `${LESSON_ORIGIN}/login`,
            reuseExistingServer: !process.env.CI,
            env: {
                API_URL: LESSON_API_ORIGIN,
                CATALOG_PREVIEW_TOKEN: "",
                NEXT_PUBLIC_SUPABASE_URL: FAKE_AUTH_ORIGIN,
                NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "e2e-publishable-key",
                NEXT_TELEMETRY_DISABLED: "1",
                SNAPSHOT_PURGE_SECRET: PURGE_SECRET,
            },
        },
        {
            // The preview build again, holding a credential only lesson.spec.ts uses. Its reads are attributable in the shared API log.
            command: `npx next start -p ${LESSON_PREVIEW_PORT}`,
            url: `${LESSON_PREVIEW_ORIGIN}/login`,
            reuseExistingServer: !process.env.CI,
            env: {
                NEXT_DIST_DIR: PREVIEW_DIST,
                API_URL: PREVIEW_API_ORIGIN,
                CATALOG_PREVIEW_TOKEN: LESSON_PREVIEW_TOKEN,
                NEXT_PUBLIC_SUPABASE_URL: FAKE_AUTH_ORIGIN,
                NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "e2e-publishable-key",
                NEXT_TELEMETRY_DISABLED: "1",
                SNAPSHOT_PURGE_SECRET: PURGE_SECRET,
            },
        },
        {
            // The item-state double the reader build's browser calls (P7-T45); only readerControls.spec.ts and leak.spec.ts use it.
            command: `node tests/e2e/catalog/fake-api.mjs ${ITEM_API_PORT}`,
            url: `${ITEM_API_ORIGIN}/health`,
            reuseExistingServer: !process.env.CI,
        },
        {
            // Its private catalog double, so the main double's catalog log is not touched by the reader build.
            command: `node tests/e2e/catalog/fake-api.mjs ${READER_CATALOG_PORT}`,
            url: `${READER_CATALOG_ORIGIN}/health`,
            reuseExistingServer: !process.env.CI,
        },
        {
            // The reader build: production, with the Prepare flag on and the browser's API origin at the item-state double.
            command: `rm -rf ${READER_DIST}/cache/fetch-cache && npx next build && npx next start -p ${READER_PORT}`,
            url: `${READER_ORIGIN}/login`,
            reuseExistingServer: !process.env.CI,
            timeout: 300_000,
            env: {
                NEXT_DIST_DIR: READER_DIST,
                API_URL: READER_CATALOG_ORIGIN,
                NEXT_PUBLIC_API_URL: ITEM_API_ORIGIN,
                NEXT_PUBLIC_PREP_ENABLED: "true",
                NEXT_PUBLIC_PREPARATION_EXPERIENCE_ENABLED: "true",
                NEXT_PUBLIC_PREPARATION_FLASHCARDS_ENABLED: "true",
                NEXT_PUBLIC_DSA_CURRICULUM_ENABLED: "true",
                NEXT_PUBLIC_BEHAVIORAL_V2_ENABLED: "true",
                NEXT_PUBLIC_BEHAVIORAL_V2_IMPORT_ENABLED: "true",
                NEXT_PUBLIC_BEHAVIORAL_V2_JD_FIT_ENABLED: "true",
                NEXT_PUBLIC_BEHAVIORAL_V2_MISSIONS_ENABLED: "true",
                NEXT_PUBLIC_BEHAVIORAL_V2_RECALL_ENABLED: "true",
                NEXT_PUBLIC_BEHAVIORAL_V2_TEXT_MOCK_ENABLED: "true",
                CATALOG_PREVIEW_TOKEN: "",
                NEXT_PUBLIC_SUPABASE_URL: FAKE_AUTH_ORIGIN,
                NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "e2e-publishable-key",
                NEXT_TELEMETRY_DISABLED: "1",
                SNAPSHOT_PURGE_SECRET: PURGE_SECRET,
            },
        },
        {
            // The B1 practice-comparison build: the same preparation-capable reader configuration plus the compile-time
            // practice flag. Keeping it out of the ordinary reader build preserves the reader's practice-off traffic invariant.
            command: `rm -rf ${B1_DIST}/cache/fetch-cache && npx next build && npx next start -p ${B1_PORT}`,
            url: `${B1_ORIGIN}/login`,
            reuseExistingServer: !process.env.CI,
            timeout: 300_000,
            env: {
                NEXT_DIST_DIR: B1_DIST,
                API_URL: READER_CATALOG_ORIGIN,
                NEXT_PUBLIC_API_URL: ITEM_API_ORIGIN,
                NEXT_PUBLIC_PREP_ENABLED: "true",
                NEXT_PUBLIC_PREPARATION_EXPERIENCE_ENABLED: "true",
                NEXT_PUBLIC_PREPARATION_FLASHCARDS_ENABLED: "true",
                NEXT_PUBLIC_PREPARATION_MEMORY_DIAGRAM_ENABLED: "true",
                NEXT_PUBLIC_PRACTICE_ENABLED: "true",
                NEXT_PUBLIC_BEHAVIORAL_V2_ENABLED: "true",
                NEXT_PUBLIC_BEHAVIORAL_V2_IMPORT_ENABLED: "true",
                NEXT_PUBLIC_BEHAVIORAL_V2_JD_FIT_ENABLED: "true",
                NEXT_PUBLIC_BEHAVIORAL_V2_MISSIONS_ENABLED: "true",
                NEXT_PUBLIC_BEHAVIORAL_V2_RECALL_ENABLED: "true",
                NEXT_PUBLIC_BEHAVIORAL_V2_TEXT_MOCK_ENABLED: "true",
                // Mock rounds activate only against the API-backed surface; the reader keeps the fake default because
                // the Prepare behavioral journey shares its compiled bundle and reads the in-browser fake there.
                NEXT_PUBLIC_BEHAVIORAL_V2_SOURCE: "api",
                CATALOG_PREVIEW_TOKEN: "",
                NEXT_PUBLIC_SUPABASE_URL: FAKE_AUTH_ORIGIN,
                NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "e2e-publishable-key",
                NEXT_TELEMETRY_DISABLED: "1",
                SNAPSHOT_PURGE_SECRET: PURGE_SECRET,
            },
        },
        {
            // The Prepare journey's catalog: the double above with the six behavioral Lessons added from the repository's fixtures (prepare/journey.spec.ts).
            command: `node tests/e2e/prepare/serve-catalog.mjs ${PREPARE_API_PORT}`,
            url: `${PREPARE_API_ORIGIN}/health`,
            reuseExistingServer: !process.env.CI,
        },
        {
            // The reader build (Prepare flag on) served again with its catalog at that double. The browser's Prepare API is answered inside each test.
            command: `npx next start -p ${PREPARE_PORT}`,
            url: `${PREPARE_ORIGIN}/login`,
            reuseExistingServer: !process.env.CI,
            env: {
                NEXT_DIST_DIR: READER_DIST,
                API_URL: PREPARE_API_ORIGIN,
                NEXT_PUBLIC_API_URL: ITEM_API_ORIGIN,
                NEXT_PUBLIC_PREP_ENABLED: "true",
                CATALOG_PREVIEW_TOKEN: "",
                NEXT_PUBLIC_SUPABASE_URL: FAKE_AUTH_ORIGIN,
                NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "e2e-publishable-key",
                NEXT_TELEMETRY_DISABLED: "1",
                SNAPSHOT_PURGE_SECRET: PURGE_SECRET,
            },
        },
        {
            // Private billing and catalog doubles for the purchase-enabled build, so checkout state is never shared with billing.spec.ts.
            command: `node tests/e2e/catalog/fake-api.mjs ${PURCHASE_BILLING_API_PORT}`,
            url: `${PURCHASE_BILLING_API_ORIGIN}/health`,
            reuseExistingServer: !process.env.CI,
        },
        {
            command: `node tests/e2e/catalog/fake-api.mjs ${PURCHASE_CATALOG_PORT}`,
            url: `${PURCHASE_CATALOG_ORIGIN}/health`,
            reuseExistingServer: !process.env.CI,
        },
        {
            // The purchase regression build: the only one with the public purchase flag on. Checkout URLs are intercepted in tests.
            command: `rm -rf ${PURCHASE_DIST}/cache/fetch-cache && npx next build && npx next start -p ${PURCHASE_PORT}`,
            url: `${PURCHASE_ORIGIN}/login`,
            reuseExistingServer: !process.env.CI,
            timeout: 300_000,
            env: {
                NEXT_DIST_DIR: PURCHASE_DIST,
                API_URL: PURCHASE_CATALOG_ORIGIN,
                NEXT_PUBLIC_API_URL: PURCHASE_BILLING_API_ORIGIN,
                NEXT_PUBLIC_PURCHASE_ENABLED: "true",
                PREMIUM_CONCEPTS_ENABLED: "true",
                CATALOG_PREVIEW_TOKEN: "",
                NEXT_PUBLIC_SUPABASE_URL: FAKE_AUTH_ORIGIN,
                NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "e2e-publishable-key",
                NEXT_TELEMETRY_DISABLED: "1",
                SNAPSHOT_PURGE_SECRET: PURGE_SECRET,
            },
        },
        {
            // A private preview API double whose reads catalog.spec.ts slows or fails on demand, so no other test sees a fault.
            // It omits embedded Track outlines so the separate-Track failure path remains exercisable.
            command: `node tests/e2e/catalog/fake-api.mjs ${FAULT_API_PORT}`,
            url: `${FAULT_API_ORIGIN}/health`,
            reuseExistingServer: !process.env.CI,
            env: { FAKE_API_PREVIEW_TOKEN: PREVIEW_TOKEN, FAKE_API_RELATED_TRACKS: "off" },
        },
        {
            // The preview build again. A preview sends every read uncached, so an injected fault is never masked by the data cache.
            command: `npx next start -p ${FAULT_PORT}`,
            url: `${FAULT_ORIGIN}/login`,
            reuseExistingServer: !process.env.CI,
            env: {
                NEXT_DIST_DIR: PREVIEW_DIST,
                API_URL: FAULT_API_ORIGIN,
                CATALOG_PREVIEW_TOKEN: PREVIEW_TOKEN,
                // A preview waits for its reads by default (they are never cached); this one opts in so the pending state can be seen.
                HOME_READ_BUDGET_MS: "800",
                NEXT_PUBLIC_SUPABASE_URL: FAKE_AUTH_ORIGIN,
                NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "e2e-publishable-key",
                NEXT_TELEMETRY_DISABLED: "1",
                SNAPSHOT_PURGE_SECRET: PURGE_SECRET,
            },
        },
        {
            // A private fault-injectable double for the cache-invalidation pins: no other test reads it, so its
            // Data Cache, its copies and its faults belong to cacheInvalidation.spec.ts alone.
            command: `node tests/e2e/catalog/fake-api.mjs ${INVALIDATION_API_PORT}`,
            url: `${INVALIDATION_API_ORIGIN}/health`,
            reuseExistingServer: !process.env.CI,
        },
        {
            // The production build above, served again with `API_URL` at that double. Production, not preview:
            // the shareable reads are cached exactly as the live site caches them.
            command: `npx next start -p ${INVALIDATION_PORT}`,
            url: `http://localhost:${INVALIDATION_PORT}/login`,
            reuseExistingServer: !process.env.CI,
            env: {
                API_URL: INVALIDATION_API_ORIGIN,
                CATALOG_PREVIEW_TOKEN: "",
                NEXT_PUBLIC_SUPABASE_URL: FAKE_AUTH_ORIGIN,
                NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "e2e-publishable-key",
                NEXT_TELEMETRY_DISABLED: "1",
                SNAPSHOT_PURGE_SECRET: PURGE_SECRET,
            },
        },
    ],
});
