import type { PrepClient } from "./client";

/**
 * Every completed item id (FE-3 §10.3). `"unserved"` where the backend has no such list: it answers 404, or 422 for
 * "completed" read as an item id. Null when the read failed. `token` sends every page as one learner.
 */
export async function completedIds(client: Pick<PrepClient, "getCompleted">, token?: string): Promise<Set<string> | "unserved" | null> {
   const ids = new Set<string>();
   for (let offset = 0; ; ) {
      const page = await client.getCompleted({ limit: 100, offset }, token);
      if (page.status === "notFound" || page.status === "invalid") return "unserved";
      if (page.status !== "ok") return null;
      for (const { content_id } of page.data.items) ids.add(content_id);
      offset += page.data.items.length;
      if (page.data.items.length === 0 || offset >= page.data.total) return ids;
   }
}
