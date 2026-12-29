import "server-only";

import { getStore, type Store } from "@netlify/blobs";

import type { SnapshotEntry, SnapshotStore } from "./snapshot";

/**
 * The hosted binding of the snapshot store: Netlify Blobs, the owner's chosen store. One site-scoped store —
 * the entries are meant to survive instance recycles and deploys of one deployment — with the environment
 * namespace already inside every key (`snap:v1:preview|local|production:…`), so a shared store never mixes them.
 *
 * Every operation degrades to the no-copy behaviour on any error: a blob store outage is exactly a failure the
 * catalog client already knows how to answer, and it must never take a catalog read down with it.
 */

const STORE_NAME = "catalog-snapshots";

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
         const entry = await this.blobs.get(key, { type: "json", consistency: "strong" });
         // Anything unexpected is no copy at all: the client's own shape guard decides what may serve.
         if (!entry || typeof entry !== "object" || typeof entry.storedAt !== "number") return undefined;
         return entry as SnapshotEntry;
      } catch {
         return undefined;
      }
   }

   async write(key: string, entry: SnapshotEntry): Promise<void> {
      try {
         await this.blobs.setJSON(key, entry);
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
      // silently while copies still serve. It throws so the endpoint can answer honestly.
      await this.blobs.deleteAll();
   }
}

/** Constructed lazily and only on Netlify: off-platform there is no site context and the constructor throws. */
let binding: NetlifyBlobsSnapshotStore | undefined;

export function netlifyBlobsSnapshotStore(): NetlifyBlobsSnapshotStore {
   if (!binding) binding = new NetlifyBlobsSnapshotStore();
   return binding;
}
