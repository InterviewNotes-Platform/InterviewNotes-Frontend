import "server-only";

import { createHash } from "node:crypto";

import { isPreview } from "./preview";
import { netlifyBlobsSnapshotStore } from "./snapshot-netlify";

/**
 * The public-content snapshot store (specs contract `content-platform/public-content-snapshot-contract-2026-12-29.md`).
 *
 * A server-side copy of signed-out, public, shared catalog reads, written whole after one successful response and
 * served only when a fresh read fails or times out. It exists so a sleeping backend does not leave the first
 * visitor of a cold instance with the retry screen. The store never holds a session-carrying read, a filtered or
 * cursor-shaped list, Premium material, or anything personalised: the whitelist lives in the caller
 * (`copyablePublicPath`), the write-time canary scan here is the second belt (M2).
 *
 * This module is the store interface plus binding selection. On Netlify the binding is the owner's chosen hosted
 * store (`snapshot-netlify.ts`): one site-scoped blob store shared by the deployment's instances, so a cold
 * instance reads what warm ones wrote. Everywhere else — local development, tests, any other host — it is the
 * in-memory binding, a per-instance resilience exactly as before. The interface is async so the bindings are
 * interchangeable for every caller.
 */

/** Serve-on-failure age: how old a copy may be when it is the only answer left (contract §4.2). */
export const SNAPSHOT_SERVE_ON_FAILURE_MS = 72 * 3_600_000;
/** Entry bound, exactly as the in-memory copy before it (M5). */
export const SNAPSHOT_MAX_ENTRIES = 64;

/** Keys of body content a whitelisted metadata response must never carry (M2 canary scan). */
const BODY_CONTENT_KEYS = ["body", "sections", "content", "markdown"];

export interface SnapshotEntry {
   body: unknown;
   storedAt: number;
   /** The moment the read that produced this copy started. A purge invalidates the answer every in-flight read
       was written from, so a copy whose read began before the purge is not live whenever its write happened to
       land — the one ordering the store alone cannot see (a network write completing after the clear). Entries
       written before this field existed carry none and are live exactly as before: legacy, one serve bounded. */
   verifiedAt?: number;
}

export interface SnapshotStore {
   read(key: string): Promise<SnapshotEntry | undefined>;
   write(key: string, entry: SnapshotEntry): Promise<void>;
   delete(key: string): Promise<void>;
   clear(): Promise<void>;
   /** The last purge's wall time, or undefined when no purge ever landed. Throws when the read itself fails —
       the caller must fail closed, because it cannot know whether what it holds predates a purge it cannot see. */
   readPurgeTime(): Promise<number | undefined>;
   /** Written after the emptying, in the purge's own act. Throws when the write fails: an invalidation the
       operator believes in but the store cannot prove never happened. The write is monotonic — a marker never
       moves backwards — because two purges can overlap, and an older cutoff stored last would acquit copies
       the newer purge invalidated. */
   writePurgeTime(at: number): Promise<void>;
}

/** The reserved marker key: no environment or digest segment, so no content key can ever collide with it. */
export const SNAPSHOT_PURGE_MARKER_KEY = "snap:v1:purge-time";

/** One read of entry and marker beside it, judged together: a copy whose read began before the last purge is
    not live whenever its write landed, and a marker that cannot be read closes every copy — never a guess. */
export async function readLiveSnapshot(store: SnapshotStore, key: string): Promise<SnapshotEntry | undefined> {
   const [entry, purgeTime] = await Promise.all([store.read(key), store.readPurgeTime().catch(() => -1)]);
   if (!entry || purgeTime === -1) return undefined;
   if (purgeTime !== undefined && entry.verifiedAt !== undefined && entry.verifiedAt < purgeTime) return undefined;
   return entry;
}

/** The deployment environment namespace (M4): preview, production and local entries never mix. */
export function snapshotEnvironment(apiBase: string): string {
   if (isPreview()) return "preview";
   try {
      const { hostname } = new URL(apiBase);
      if (hostname === "localhost" || hostname === "127.0.0.1" || hostname === "[::1]") return "local";
   } catch {
      // a malformed base is nobody's snapshot
   }
   return "production";
}

/**
 * The store key: environment namespace plus a digest of the API origin and the exact read path, so no raw
 * query ever names an entry. The origin is inside the digest because the namespace alone does not separate
 * two non-local APIs: a site-wide store is shared across deploys, and a deploy built against another API
 * must never write entries its sibling reads — different backends are different content.
 */
export function snapshotKey(apiBase: string, path: string): string {
   let origin = apiBase;
   try {
      origin = new URL(apiBase).origin;
   } catch {
      // a malformed base digests as given: still nobody else's key
   }
   const digest = createHash("sha256").update(`${origin}\n${path}`).digest("hex").slice(0, 24);
   return `snap:v1:${snapshotEnvironment(apiBase)}:${digest}`;
}

/**
 * The write-time canary scan (M2): a response carrying body-content keys anywhere in its shape is not a public
 * metadata answer, whatever path it arrived on. Returns true when the body is clean enough to store.
 */
export function passesSnapshotScan(body: unknown, depth = 0): boolean {
   if (body === null || typeof body !== "object") return true;
   if (depth > 12) return false;
   if (Array.isArray(body)) return body.every((item) => passesSnapshotScan(item, depth + 1));
   for (const [key, value] of Object.entries(body)) {
      if (BODY_CONTENT_KEYS.includes(key)) return false;
      if (!passesSnapshotScan(value, depth + 1)) return false;
   }
   return true;
}

/**
 * The write-time canary scan for item bodies (M2, extended set): body content is exactly what an item read
 * carries, so the belt here is the withholding marker instead. A signed-out public answer never contains
 * Premium material by construction — a withheld section arrives as a marker, never its text — so a response
 * that carries a truthy withholding marker (`withheld`, `sections_withheld`) anywhere is a caller-shaped answer and is not stored: better a public
 * item with Premium sections unsnapshotted than one withheld line in the store. Returns true when the body
 * is clean enough to store.
 */
export function passesItemSnapshotScan(body: unknown, depth = 0): boolean {
   if (body === null || typeof body !== "object") return true;
   if (depth > 12) return false;
   if (Array.isArray(body)) return body.every((item) => passesItemSnapshotScan(item, depth + 1));
   for (const [key, value] of Object.entries(body)) {
      if (key.includes("withheld") && value) return false;
      if (!passesItemSnapshotScan(value, depth + 1)) return false;
   }
   return true;
}

/** The memory binding's backing, behind a constructor seam: tests stand two instances up over one backing,
    exactly what two server instances over one hosted store are. */
export interface MemoryBacking {
   entries: Map<string, SnapshotEntry>;
   purgeTime: number | undefined;
}

// Exported for the two-instances-one-store test seam only: production code reaches the one shared binding
// through `snapshotStore()`, never a construction of its own.
export class MemorySnapshotStore implements SnapshotStore {
   private readonly backing: MemoryBacking;

   constructor(backing?: MemoryBacking) {
      this.backing = backing ?? { entries: new Map(), purgeTime: undefined };
   }

   private get entries() {
      return this.backing.entries;
   }

   async readPurgeTime(): Promise<number | undefined> {
      return this.backing.purgeTime;
   }

   async writePurgeTime(at: number): Promise<void> {
      // Monotonic, and synchronously so: the marker may move forward, never back — an older purge's write
      // landing after a newer one's must not acquit the copies the newer purge invalidated. The read and the
      // write are one synchronous step, so within a process no interleaving can slip between them.
      this.backing.purgeTime = Math.max(this.backing.purgeTime ?? 0, at);
   }

   async read(key: string): Promise<SnapshotEntry | undefined> {
      return this.entries.get(key);
   }

   async write(key: string, entry: SnapshotEntry): Promise<void> {
      // Writing refreshes recency: a copy in use is rewritten on every successful read, so the entries a
      // cold instance is least likely to need are the ones evicted — never the shared reads every visitor
      // makes, however many single-visit items pass through the store.
      this.entries.delete(key);
      if (this.entries.size >= SNAPSHOT_MAX_ENTRIES) {
         const oldest = this.entries.keys().next().value;
         if (oldest !== undefined) this.entries.delete(oldest);
      }
      this.entries.set(key, entry);
   }

   async delete(key: string): Promise<void> {
      this.entries.delete(key);
   }

   async clear(): Promise<void> {
      this.entries.clear();
   }
}

// The memory binding lives on globalThis for the same reason the purge generation does: the framework may load
// this module once per server bundle, and a page render and a route handler are not one module graph. A store in
// module memory is per-bundle, not per-instance — the purge endpoint would empty a store the renders never read,
// which is exactly how the invalidation would silently do nothing. The hosted binding needs none of this: the
// blobs are shared by construction.
const memorySlot = globalThis as { __catalogSnapshotMemoryStore?: SnapshotStore };
const memory: SnapshotStore = memorySlot.__catalogSnapshotMemoryStore ?? new MemorySnapshotStore();
memorySlot.__catalogSnapshotMemoryStore = memory;

// The resolution decision stays module memory: every bundle resolves once and reaches the same binding — the
// shared memory store above or the shared blobs — so duplication here costs a probe, never consistency.
let resolved: SnapshotStore | undefined;

// The purge generation, per instance: every purge bumps it before the store is emptied. A write produced by a
// read that started before the bump is stale the moment it lands — an in-flight refresh must not resurrect what
// the purge just invalidated, or the operator's withdrawal would stand defeated by whichever reads happened to be
// in the air. What one instance cannot see is another's in-flight read; on the shared store that residue is one
// serve wide at most, and the refresh behind it retires it again — bounded, never silent.
// It lives on globalThis because the framework may load this module once per server bundle — a page render and a
// route handler are not one module graph — and the guard is worth exactly the shared memory it is written in.
const generationSlot = globalThis as { __catalogSnapshotPurgeGeneration?: number };

/** The generation of the last purge on this instance; a read captures it at its start and writes only if it stands. */
export function snapshotPurgeGeneration(): number {
   return generationSlot.__catalogSnapshotPurgeGeneration ?? 0;
}

/** Empty the store and invalidate every in-flight read's write in one act: the bump lands before the emptying. */
export function purgeSnapshotStore(): Promise<void> {
   generationSlot.__catalogSnapshotPurgeGeneration = snapshotPurgeGeneration() + 1;
   const purgedAt = Date.now();
   // Purges are operator acts and rare, but two can still overlap — and an older cutoff stored last would
   // acquit copies the newer purge invalidated. Within a process the store operations serialize on this chain
   // in call order, so each purge's emptying and marker write complete before the next begins: ordering is
   // exact by construction, and the binding's monotonic write covers what the chain cannot reach across
   // instances. A purge's failure never breaks the chain behind it — the next purge must still run.
   const running = purgeChainSlot.__catalogSnapshotPurgeChain ?? Promise.resolve();
   const next = running.then(runStorePurge, runStorePurge);
   purgeChainSlot.__catalogSnapshotPurgeChain = next.catch(() => {});
   return next;

   async function runStorePurge(): Promise<void> {
      // The store's own marker, written after the emptying: the purge time is the store's fact, not one instance's
      // memory — a second or a cold instance reads it beside every entry and judges the same. A failed marker
      // write throws with the clear's own failure: the operator must never believe an invalidation that is not
      // written down where the copies live.
      await snapshotStore().clear();
      await snapshotStore().writePurgeTime(purgedAt);
   }
}

// The per-process serialization of the store acts of overlapping purges, shared across module graphs like
// every piece of the store's coordinating state.
const purgeChainSlot = globalThis as { __catalogSnapshotPurgeChain?: Promise<void> };



/**
 * The active binding, decided once per instance by trying the hosted store itself rather than by guessing an
 * environment variable. Constructing it outside the Netlify runtime throws (there is no site context) — which is
 * exactly the guarantee that no local run, test or validation may write to the hosted store — and the memory
 * binding is the answer everywhere the construction fails. An instance never changes platforms mid-life, so the
 * first answer stands for the process.
 */
export function snapshotStore(): SnapshotStore {
   if (!resolved) {
      try {
         resolved = netlifyBlobsSnapshotStore();
      } catch {
         resolved = memory;
      }
   }
   return resolved;
}
