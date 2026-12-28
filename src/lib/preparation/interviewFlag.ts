/*
 * The interview line's device flag (MO-1 v1.1 F4): localStorage in-interview holds the NUMBER OF LINES the
 * learner's line takes on a phone — '1' or '2' — never the role or the date themselves. The pre-paint script
 * and the mount sync copy it onto html as data-interview, exactly like Practice's record: the slot's height
 * is chosen before the paint and never changes while the page is on screen, so the card below never moves
 * after the one accepted first arrival. Removed on sign-out and an account change; when a profile save
 * surface ships it writes the flag there too.
 */

export const INTERVIEW_STORAGE_KEY = "in-interview";

/** The pre-paint read: only the html record, and only the honest values. */
export const INTERVIEW_PREPAIN_SCRIPT = `(function(){var v=null;try{v=localStorage.getItem("${INTERVIEW_STORAGE_KEY}");}catch(e){}if(v==="1"||v==="2"){document.documentElement.dataset.interview=v;}else{delete document.documentElement.dataset.interview;}})();`;

function readFlag(): "1" | "2" | null {
   try {
      const value = localStorage.getItem(INTERVIEW_STORAGE_KEY);
      return value === "1" || value === "2" ? value : null;
   } catch {
      return null;
   }
}

/** The device remembers the line's shape — never its content. */
export function setInterviewFlag(lines: 1 | 2): void {
   try {
      localStorage.setItem(INTERVIEW_STORAGE_KEY, String(lines));
   } catch {
      // A device convenience only.
   }
}

export function clearInterviewFlag(): void {
   try {
      localStorage.removeItem(INTERVIEW_STORAGE_KEY);
   } catch {
      // A device convenience only.
   }
}

/** Whether this device carries the flag — the failed read's retry shows only where it does (v1.1 F4). */
export function hasInterviewFlag(): boolean {
   return readFlag() !== null;
}

/** The one runtime writer of the html record: a layout effect as Progress mounts on a client navigation. */
export function syncInterviewAttribute(): void {
   const value = readFlag();
   if (value) document.documentElement.dataset.interview = value;
   else delete document.documentElement.dataset.interview;
}
