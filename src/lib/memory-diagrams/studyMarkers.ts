/** In-memory one-shot markers for the sitting immediately after Start. They are never a source of truth:
    a reload loses the sitting, so the attempt correctly opens straight at the learner drawing. */
const studyOnce = new Set<string>();

export function markMemoryStudyOnce(attemptId: string): void {
   studyOnce.add(attemptId);
}

export function hasMemoryStudyOnce(attemptId: string): boolean {
   return studyOnce.has(attemptId);
}

export function takeMemoryStudyOnce(attemptId: string): boolean {
   if (!studyOnce.delete(attemptId)) return false;
   return true;
}
