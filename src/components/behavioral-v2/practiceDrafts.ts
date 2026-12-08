export type StoredAnswerDraft = { prompt: string; answer: string; questionKey: string };

const DRAFT_PREFIX = "interviewnotes.behavioral-v2.practice-draft.v1";
const DRAFT_OWNER_KEY = "interviewnotes.behavioral-v2.practice-draft-owner.v1";

let currentOwner: string | null | undefined;

export function answerDraftKey(sessionId: string, turnIndex: number) {
   return `${DRAFT_PREFIX}:${sessionId}:${turnIndex}`;
}

export function readAnswerDraft(sessionId: string, turnIndex: number): StoredAnswerDraft | null {
   try {
      const raw = window.sessionStorage.getItem(answerDraftKey(sessionId, turnIndex));
      const parsed: unknown = raw ? JSON.parse(raw) : null;
      if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return null;
      const row = parsed as Partial<StoredAnswerDraft>;
      if (typeof row.prompt !== "string" || typeof row.answer !== "string" || typeof row.questionKey !== "string") return null;
      if (row.prompt.length > 10000 || row.answer.length > 10000 || row.questionKey.length > 500) return null;
      return { prompt: row.prompt, answer: row.answer, questionKey: row.questionKey };
   } catch {
      return null;
   }
}

function hasAnswerDrafts() {
   try {
      for (let index = 0; index < window.sessionStorage.length; index += 1) {
         const key = window.sessionStorage.key(index);
         if (key?.startsWith(`${DRAFT_PREFIX}:`)) return true;
      }
   } catch {
      // Storage blocked.
   }
   return false;
}

export function setPracticeDraftOwner(owner: string | null) {
   currentOwner = owner;
}

export function writeAnswerDraft(sessionId: string, turnIndex: number, draft: StoredAnswerDraft) {
   try {
      const key = answerDraftKey(sessionId, turnIndex);
      if (!draft.prompt && !draft.answer) {
         window.sessionStorage.removeItem(key);
         if (!hasAnswerDrafts()) clearPracticeDraftOwner();
      } else {
         window.sessionStorage.setItem(key, JSON.stringify(draft));
         if (currentOwner) writePracticeDraftOwner(currentOwner);
      }
   } catch {
      // Storage blocked: the server transcript still protects submitted answers.
   }
}

export function clearAnswerDraft(sessionId: string, turnIndex: number) {
   try {
      window.sessionStorage.removeItem(answerDraftKey(sessionId, turnIndex));
      if (!hasAnswerDrafts()) clearPracticeDraftOwner();
   } catch {
      // Storage blocked.
   }
}

export function clearAnswerDrafts(sessionId: string) {
   try {
      const prefix = `${DRAFT_PREFIX}:${sessionId}:`;
      for (let index = window.sessionStorage.length - 1; index >= 0; index -= 1) {
         const key = window.sessionStorage.key(index);
         if (key?.startsWith(prefix)) window.sessionStorage.removeItem(key);
      }
      if (!hasAnswerDrafts()) clearPracticeDraftOwner();
   } catch {
      // Storage blocked.
   }
}

/** Local-preview reset/delete lifecycle: erase every unsubmitted draft in this tab. */
export function clearAllAnswerDrafts() {
   try {
      for (let index = window.sessionStorage.length - 1; index >= 0; index -= 1) {
         const key = window.sessionStorage.key(index);
         if (key?.startsWith(`${DRAFT_PREFIX}:`)) window.sessionStorage.removeItem(key);
      }
      clearPracticeDraftOwner();
   } catch {
      // Storage blocked.
   }
}

export function answerDraftsPresent() {
   return hasAnswerDrafts();
}

export function readPracticeDraftOwner(): string | null {
   try {
      return window.sessionStorage.getItem(DRAFT_OWNER_KEY);
   } catch {
      return null;
   }
}

export function writePracticeDraftOwner(owner: string) {
   try {
      window.sessionStorage.setItem(DRAFT_OWNER_KEY, owner);
   } catch {
      // Storage blocked.
   }
}

export function clearPracticeDraftOwner() {
   try {
      window.sessionStorage.removeItem(DRAFT_OWNER_KEY);
   } catch {
      // Storage blocked.
   }
}
