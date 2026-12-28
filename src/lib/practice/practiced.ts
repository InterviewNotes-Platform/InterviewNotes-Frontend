/*
 * Practice's first visit (MO-1 v1.1 §4): the server always renders the first-visit view — except a build
 * without practice, which omits the intro parts outright — and the view is chosen before the first paint from
 * the device flag, never changing while the page is on screen. A read may write the flag; the new view appears
 * on the next visit. The flag holds only '1', no user id and no practice content, and every access is inside
 * try/catch: when storage is blocked the reader simply gets the first-visit view.
 */

import { practiceEnabled } from "@/lib/practice-flag";

export const PRACTICED_STORAGE_KEY = "in-practiced";

/** The pre-paint read: only the html record, never a layout change after paint. */
export const PRACTICED_PREPAIN_SCRIPT = `(function(){var v=null;try{v=localStorage.getItem("${PRACTICED_STORAGE_KEY}");}catch(e){}if(v==="1"){document.documentElement.dataset.practiced="";}else{delete document.documentElement.dataset.practiced;}})();`;

function readFlag(): boolean {
   try {
      return localStorage.getItem(PRACTICED_STORAGE_KEY) === "1";
   } catch {
      return false;
   }
}

/** The record written: the next visit opens compact. Never the attribute — the mounted page never changes. */
export function markPracticed(): void {
   try {
      localStorage.setItem(PRACTICED_STORAGE_KEY, "1");
   } catch {
      // A preference only.
   }
}

/** The record removed: the next visit is a first visit again. Never the attribute, for the same rule. */
export function unmarkPracticed(): void {
   try {
      localStorage.removeItem(PRACTICED_STORAGE_KEY);
   } catch {
      // A preference only.
   }
}

/** The one runtime writer of the html record (MO-1 v1.1): a layout effect as Practice mounts on a client-side
    navigation, before that paint — the mirror of the pre-paint script on a full load. Nowhere else may set it:
    not a read, not a storage event from another tab, not while the page is on screen. */
export function syncPracticedAttribute(): void {
   if (readFlag()) document.documentElement.dataset.practiced = "";
   else delete document.documentElement.dataset.practiced;
}

/** The build-time switch the page's server side uses: a build without practice omits the intro parts outright,
    so no hiding is ever needed there. */
export function practiceBuildOmitsIntro(): boolean {
   return !practiceEnabled();
}
