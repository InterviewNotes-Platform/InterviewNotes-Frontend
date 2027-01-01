export const DEFAULT_AUTH_REDIRECT = "/#tracks";

const PARSE_BASE = "http://redirect.invalid";
const CATALOG_STATIC_PATHS = new Set(["/", "/knowledge", "/about", "/help", "/practice", "/problems", "/tracks", "/tracks/all", "/practice/history", "/practice/mocks", "/practice/coding", "/progress", "/progress/mistakes", "/progress/flashcards", "/progress/drawings", "/pricing", "/pricing/concepts", "/account/billing", "/prepare", "/prepare/new", "/prepare/data", "/prepare/stories", "/prepare/stories/new", "/prepare/behavioral"]);
const PREPARE_ANSWER_PATH = /^\/prepare\/answers\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PREPARE_STORY_PATH = /^\/prepare\/stories\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PRACTICE_ATTEMPT_PATH = /^\/practice\/attempts\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MEMORY_DRAWING_PATH = /^\/progress\/drawings\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PRACTICE_MOCK_PATH = /^\/practice\/mocks\/(session-)?[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CATALOG_ITEM_PATH = /^\/(tracks|lessons|problems|knowledge)\/[A-Za-z0-9._~-]+$/;
const TRACK_MODULE_PATH = /^\/tracks\/[A-Za-z0-9._~-]+\/modules\/[A-Za-z0-9._~-]+$/;

// Returns a same-origin canonical catalog or owned-workspace path (with query and hash), or the default for anything else.
// The parsed result is checked, not the raw string, so tabs, backslashes and dot-segments
// cannot smuggle in a protocol-relative "//host" destination.
export function safeRedirectPath(value: string | null | undefined): string {
    if (!value?.startsWith("/")) return DEFAULT_AUTH_REDIRECT;

    let url: URL;
    try {
        url = new URL(value, PARSE_BASE);
    } catch {
        return DEFAULT_AUTH_REDIRECT;
    }

    if (url.origin !== PARSE_BASE || url.pathname.startsWith("//")) return DEFAULT_AUTH_REDIRECT;
    if (!CATALOG_STATIC_PATHS.has(url.pathname) && !CATALOG_ITEM_PATH.test(url.pathname) && !TRACK_MODULE_PATH.test(url.pathname) && !PREPARE_ANSWER_PATH.test(url.pathname) && !PREPARE_STORY_PATH.test(url.pathname) && !PRACTICE_ATTEMPT_PATH.test(url.pathname) && !MEMORY_DRAWING_PATH.test(url.pathname) && !PRACTICE_MOCK_PATH.test(url.pathname)) {
        return DEFAULT_AUTH_REDIRECT;
    }
    return url.pathname + url.search + url.hash;
}

export function authCallbackUrl(origin: string, redirect: string | null): string {
    const callback = new URL("/auth/callback", origin);
    const next = safeRedirectPath(redirect);
    if (next !== DEFAULT_AUTH_REDIRECT) callback.searchParams.set("next", next);
    return callback.toString();
}
