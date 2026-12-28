/*
 * Practice's first visit (the launch-layout decision): the server always renders the intro — eyebrow, the
 * H1's second half and the intro paragraph — and the stylesheet alone hides it for a reader who has practiced,
 * exactly like the reading depth. React never inserts or removes those parts: every switch is the flag and
 * the html record in one step. The flag holds only '1', it is a preference only, and it is removed on
 * sign-out, an account change, a delete-all of the practice data, a read with zero items and where the page
 * finds no session; a failed read keeps the current view.
 */

import { practiceEnabled } from "@/lib/practice-flag";

export const PRACTICED_STORAGE_KEY = "in-practiced";

// A build without practice never paints the intro at all (the launch-layout decision: signed in with practice
// off, as built, no intro — and an intro for a closed practice is no intro for anyone): the build-time switch
// is inlined into the script exactly like the flag's own read. The runtime switch below consults the one
// practiceEnabled() the whole app shares — the same env var — so a test or a build never sees the two disagree.
const PRACTICE_OFF = process.env.NEXT_PUBLIC_PRACTICE_ENABLED === "true" ? "false" : "true";

/** The pre-paint read: only the html record, never a layout change after paint. */
export const PRACTICED_PREPAIN_SCRIPT = `(function(){var off=${PRACTICE_OFF};var v=null;try{v=localStorage.getItem("${PRACTICED_STORAGE_KEY}");}catch(e){}if(off||v==="1"){document.documentElement.dataset.practiced="";}})();`;

/** Flag and record in one step — the intro never shows for this reader again. */
export function markPracticed(): void {
   try {
      localStorage.setItem(PRACTICED_STORAGE_KEY, "1");
   } catch {
      // A preference only.
   }
   document.documentElement.dataset.practiced = "";
}

/** Both removed in one step — the intro shows again, as a first visit does. On a build without practice the
    record stays regardless: it is the build's own hiding, never the learner's, so a reconciliation can never
    paint the intro of a closed practice (Devin Review on the launch layout). */
export function unmarkPracticed(): void {
   try {
      localStorage.removeItem(PRACTICED_STORAGE_KEY);
   } catch {
      // A preference only.
   }
   if (!practiceEnabled()) document.documentElement.dataset.practiced = "";
   else delete document.documentElement.dataset.practiced;
}
