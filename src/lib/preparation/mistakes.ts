import type { PreparationRepository } from "./repository";
import type { PrepMistake } from "./types";

/** Read every row in one bounded mistake status. The server caps the notebook at 500 rows; paging here is required, not optional. */
export async function readAllMistakes(repository: PreparationRepository, status: "active" | "resolved"): Promise<PrepMistake[]> {
   const items: PrepMistake[] = [];
   let offset = 0;
   for (;;) {
      const page = await repository.listMistakes({ status, limit: 100, offset });
      items.push(...page.items);
      offset += page.items.length;
      if (offset >= page.total || page.items.length === 0) return items;
   }
}

export function mistakeDueTime(mistake: PrepMistake): number {
   return mistake.next_revision_due_at ? Date.parse(mistake.next_revision_due_at) : 0;
}

/** Notebook order is revisit order: anything missing a due instant first, then the nearest due instant. Ties keep the server's newest-first order stable. */
export function compareMistakesForTrail(a: PrepMistake, b: PrepMistake): number {
   const left = mistakeDueTime(a);
   const right = mistakeDueTime(b);
   if (left === right) return 0;
   if (left === 0) return -1;
   if (right === 0) return 1;
   return left - right;
}
