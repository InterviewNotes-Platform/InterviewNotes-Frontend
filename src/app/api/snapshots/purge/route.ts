import { createHash, timingSafeEqual } from "node:crypto";

import { expireCatalogCache } from "@/lib/catalog/client";
import { purgeSnapshotStore } from "@/lib/catalog/snapshot";

export const dynamic = "force-dynamic";

/**
 * The invalidation purge (amendment 2026-12-30 §4): publication, withdrawal and entitlement changes invalidate
 * safely only because an operator can empty the snapshot store when the change is made — the active purge the
 * refresh-behind cannot be, since a copy may serve once before the fresh read behind it learns the truth.
 * One POST empties every entry the instance's binding holds; on the hosted binding that is the whole shared
 * store, so one call covers every instance of the deployment. Full-store is the safe default: the copies are
 * re-derived from the backend by ordinary traffic, never by a probe.
 *
 * The endpoint exists only where the operator secret is configured; anywhere else it is a plain 404, exactly
 * like a route that was never written. The secret is never logged, and a purge is idempotent and takes no
 * arguments: there is nothing to guess and nothing to leak. A store that fails to empty answers 500 — the
 * operator must know the invalidation did not happen, never believe it did.
 */
export async function POST(request: Request): Promise<Response> {
   const secret = process.env.SNAPSHOT_PURGE_SECRET;
   if (!secret) {
      return new Response(null, { status: 404 });
   }
   const authorization = request.headers.get("authorization") ?? "";
   const presented = authorization.startsWith("Bearer ") ? authorization.slice("Bearer ".length) : "";
   // The comparison is constant-time on digests, so the answer does not leak how much of a guess was right,
   // and hashing first keeps it constant-time however long the guess is.
   const digest = (value: string) => createHash("sha256").update(value).digest();
   if (!presented || !timingSafeEqual(digest(presented), digest(secret))) {
      return new Response(null, { status: 401 });
   }
   try {
      // The framework cache expires with the store: a tagged shareable read may hold the same body the purge
      // invalidates, and the next read must be a blocking miss, never the cached copy of what was just purged.
      expireCatalogCache();
      await purgeSnapshotStore();
   } catch {
      return new Response(null, { status: 500 });
   }
   return new Response(null, { status: 204 });
}
