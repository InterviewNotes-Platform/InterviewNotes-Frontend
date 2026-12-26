import type { ReaderMode } from "./shellPolicy";

/*
 * The reader's one device preference (FE-3 §7.3.1): Study/Read and the text size, in the first-party cookie
 * `in_reader_prefs`, value `v1.<mode>.<size>`. A layout preference only; written by nothing but an explicit change.
 */

/** Read's three type sizes (§4.1), in px; the measure stays 736 px. */
export const READ_SIZES = [17.5, 19.5, 21.5] as const;
export type ReadSize = (typeof READ_SIZES)[number];

/** The Track sidebar's fold, one state for every reader page (N2): null means never chosen, so the
    responsive default applies — expanded where the rail has room, collapsed elsewhere. */
export type SidebarFold = "open" | "closed";

export interface ReaderPrefs {
   mode: ReaderMode;
   /** Null means never chosen (`auto`): the reader keeps its responsive default. */
   chosenSize: ReadSize | null;
   /** Null means never chosen (`auto`): the rail follows the responsive default, never the page type. */
   sidebar: SidebarFold | null;
}

export const DEFAULT_READER_PREFS: ReaderPrefs = { mode: "study", chosenSize: null, sidebar: null };
export const READER_PREFS_COOKIE = "in_reader_prefs";
const ONE_YEAR = 60 * 60 * 24 * 365;

/**
 * The pre-paint read for statically rendered reader pages (N2): the server cannot know the stored fold there, so this
 * inline script records it on `<html>` before the first paint and the stylesheet mirrors the fold. Cookie-reading pages
 * never depend on it — their server render is already exact — and the shell adopts the value once hydrated.
 */
export const READER_SIDEBAR_SCRIPT = `(function(){try{var m=document.cookie.match(/(?:^|;\\s*)${READER_PREFS_COOKIE}=([^;]*)/);if(m){var p=/^v1\\.(?:study|read)\\.(?:auto|17\\.5|19\\.5|21\\.5)\\.(open|closed|auto)$/.exec(m[1]);if(p&&(p[1]==="open"||p[1]==="closed"))document.documentElement.dataset.readerSidebarOverride=p[1];}}catch(e){}})();`;
/** The practice card steps aside for a broad diagram only through JavaScript, so its first-paint state is
 * a guess the pre-paint script can make well: a plain load opens at the page top, where the diagram never
 * is — the card stays visible — while a hash arrival, a reload or a back/forward restoration can open
 * straight at the diagram, where the card must already be hidden before the observer exists (integrator
 * order, practice-card round). The attribute lives on <html> because hydration re-creates the grid; the
 * observer effect removes it when it takes over. */
export const FLOW_PREHIDE_SCRIPT = `(function(){try{var t="navigate";try{var n=performance.getEntriesByType("navigation");if(n&&n[0]&&n[0].type)t=n[0].type;}catch(x){}if(location.hash||t==="reload"||t==="back_forward")document.documentElement.dataset.flowPrehide="";}catch(e){}})();`;

const VALUE = /^v1\.(study|read)\.(auto|17\.5|19\.5|21\.5)(?:\.(auto|open|closed))?$/;

/** Anything but an exact value is ignored as a whole; a three-part value from before the fold was stored reads as never chosen. */
export function parseReaderPrefs(value: string | null | undefined): ReaderPrefs {
   const found = VALUE.exec(value ?? "");
   if (!found) return DEFAULT_READER_PREFS;
   return {
      mode: found[1] as ReaderMode,
      chosenSize: found[2] === "auto" ? null : (Number(found[2]) as ReadSize),
      sidebar: found[3] === "open" || found[3] === "closed" ? found[3] : null,
   };
}

export const serializeReaderPrefs = ({ mode, chosenSize, sidebar }: ReaderPrefs) => `v1.${mode}.${chosenSize ?? "auto"}.${sidebar ?? "auto"}`;

/** The server's read, from the request's cookies. */
export function readReaderPrefs(cookies: { get(name: string): { value: string } | undefined }): ReaderPrefs {
   return parseReaderPrefs(cookies.get(READER_PREFS_COOKIE)?.value);
}

let written = false;

export function writeReaderPrefs(prefs: ReaderPrefs): void {
   const secure = window.location.protocol === "https:" ? "; Secure" : "";
   document.cookie = `${READER_PREFS_COOKIE}=${serializeReaderPrefs(prefs)}; Path=/; Max-Age=${ONE_YEAR}; SameSite=Lax${secure}`;
   if (prefs.sidebar) document.documentElement.dataset.readerSidebarOverride = prefs.sidebar;
   else delete document.documentElement.dataset.readerSidebarOverride;
   written = true;
}

/**
 * The tab's live cookie, or null when it is absent or malformed. Statically rendered surfaces cannot know the stored
 * mode or size — their server render reads no cookie — so a fold written there merges this value rather than writing
 * the surface's defaults over the reader's choices.
 */
export function readLiveReaderPrefs(): ReaderPrefs | null {
   if (typeof document === "undefined") return null;
   const value = document.cookie.split("; ").find((pair) => pair.startsWith(`${READER_PREFS_COOKIE}=`));
   if (!value) return null;
   const raw = value.slice(READER_PREFS_COOKIE.length + 1);
   return VALUE.test(raw) ? parseReaderPrefs(raw) : null;
}

/**
 * The prefs a newly mounted reader starts from. A page served before this tab's last change (the router's cache, on back or
 * forward) would be stale, so once the tab has written the cookie it is read back; until then the server's value stands.
 */
export function initialReaderPrefs(served: ReaderPrefs): ReaderPrefs {
   if (!written) return served;
   return readLiveReaderPrefs() ?? served;
}

/** Test seam. */
export function forgetWrittenReaderPrefs(): void {
   written = false;
}
