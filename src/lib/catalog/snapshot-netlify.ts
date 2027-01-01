import "server-only";

import { getStore, type Store } from "@netlify/blobs";

import { SNAPSHOT_PURGE_MARKER_KEY, type SnapshotEntry, type SnapshotStore } from "./snapshot";

/**
 * The hosted binding of the snapshot store: Netlify Blobs, the owner's chosen store. One site-scoped store —
 * the entries are meant to survive instance recycles and deploys of one deployment — with the environment
 * namespace already inside every key (`snap:v1:preview|local|production:…`), so a shared store never mixes them.
 *
 * Every operation degrades to the no-copy behaviour on any error: a blob store outage is exactly a failure the
 * catalog client already knows how to answer, and it must never take a catalog read down with it.
 */

const STORE_NAME = "catalog-snapshots";

// A stuck call is not an error `catch` can see, and it would hold the page until the platform gives up.
export const SNAPSHOT_READ_TIMEOUT_MS = 1500;
export const SNAPSHOT_CHANGE_TIMEOUT_MS = 4000;

/** Past its limit a store call counts as a failed one; the call itself is left to finish. */
function bounded<T>(work: Promise<T>, ms: number): Promise<T> {
   let timer: ReturnType<typeof setTimeout> | undefined;
   const limit = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("the snapshot store did not answer in time")), ms);
   });
   return Promise.race([work, limit]).finally(() => clearTimeout(timer));
}

export class NetlifyBlobsSnapshotStore implements SnapshotStore {
   private readonly blobs: Store;

   constructor() {
      // Site context is automatic inside the Netlify runtime; this binding is constructed only there.
      this.blobs = getStore(STORE_NAME);
   }

   async read(key: string): Promise<SnapshotEntry | undefined> {
      try {
         // Strong consistency: the withdrawal rule deletes a copy the moment the API answers authoritatively,
         // and an eventually-consistent read could keep answering it for a window after the delete landed.
         const entry = await bounded(this.blobs.get(key, { type: "json", consistency: "strong" }), SNAPSHOT_READ_TIMEOUT_MS);
         // Anything unexpected is no copy at all: the client's own shape guard decides what may serve.
         if (!entry || typeof entry !== "object" || typeof entry.storedAt !== "number") return undefined;
         return entry as SnapshotEntry;
      } catch {
         return undefined;
      }
   }

   async write(key: string, entry: SnapshotEntry): Promise<void> {
      try {
         await bounded(this.blobs.setJSON(key, entry), SNAPSHOT_CHANGE_TIMEOUT_MS);
      } catch {
         // a lost write is one cold instance unprotected, never a failed read
      }
   }

   async delete(key: string): Promise<void> {
      try {
         await this.blobs.delete(key);
      } catch {
         // a lost delete is the withdrawal exposure the contract already bounds by age
      }
   }

   async clear(): Promise<void> {
      // The purge is the withdrawal invalidation the operator depends on: a failure must surface, never pass
      // silently while copies still serve. It throws so the endpoint can answer honestly. `deleteAll` takes
      // the marker blob with it — which is correct: the purge writes its own marker immediately after.
      await this.blobs.deleteAll();
   }

   async readPurgeTime(): Promise<number | undefined> {
      // Strong consistency, exactly like the entries: a weak read could miss the purge that just landed and
      // acquit a pre-purge copy. Unlike the entries this read does not degrade quietly — the caller cannot
      // tell a missing marker from an unread one, so a failure here must close every copy, never a guess.
      return bounded(this.readMarker(), SNAPSHOT_READ_TIMEOUT_MS);
   }

   private async readMarker(): Promise<number | undefined> {
      const marker = await this.blobs.get(SNAPSHOT_PURGE_MARKER_KEY, { type: "json", consistency: "strong" });
      return typeof marker === "number" ? marker : undefined;
   }

   async writePurgeTime(at: number): Promise<void> {
      // Monotonic, as the interface contracts: an older purge's write must never overwrite a newer one's.
      // Within a process the purge chain already serializes the writes in order; this read-modify-write covers
      // what the chain cannot — two operator purges overlapping across instances. Its residue is one overlap
      // inside a single read-write window, bounded and self-correcting: the store offers no compare-and-swap,
      // and either purge's copies age out regardless.
      const existing = await this.readMarker().catch(() => undefined);
      await this.blobs.setJSON(SNAPSHOT_PURGE_MARKER_KEY, Math.max(existing ?? 0, at));
   }
}

/** Constructed lazily and only on Netlify: off-platform there is no site context and the constructor throws. */
let binding: NetlifyBlobsSnapshotStore | undefined;

export function netlifyBlobsSnapshotStore(): NetlifyBlobsSnapshotStore {
   if (!binding) binding = new NetlifyBlobsSnapshotStore();
   return binding;
}
