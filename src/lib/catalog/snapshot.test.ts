import { describe, expect, it } from "vitest";

import { passesItemSnapshotScan, passesSnapshotScan, snapshotKey, snapshotStore, SNAPSHOT_MAX_ENTRIES } from "./snapshot";

describe("the snapshot key and environment namespace (M4)", () => {
   it("namespaces preview, local and production apart for the same path", () => {
      const keys = new Set(["https://api.beta.test", "http://localhost:8000", "https://api.test"].map((base) => snapshotKey(base, "/catalog/tracks")));
      // the local read is namespaced apart, and each distinct API origin is its own entry besides.
      expect(snapshotKey("http://localhost:8000", "/catalog/tracks")).toContain(":local:");
      expect(snapshotKey("https://api.test", "/catalog/tracks")).toContain(":production:");
      expect(keys.size).toBe(3);
   });

   it("digests the path so no raw query ever names an entry", () => {
      const key = snapshotKey("https://api.test", "/catalog/items?cursor=crafted");
      expect(key).not.toContain("crafted");
      expect(key).not.toContain("?");
   });

   it("separates two non-local APIs: a deploy built against another backend never writes keys its sibling reads", () => {
      // Both classify "production" by namespace — only the origin inside the digest keeps the shared
      // site-wide store honest across deploys built against different APIs.
      expect(snapshotKey("https://api-beta.test", "/catalog/tracks")).not.toBe(snapshotKey("https://api-prod.test", "/catalog/tracks"));
      // one origin is one key however the base string is spelled
      expect(snapshotKey("https://api-prod.test/", "/catalog/tracks")).toBe(snapshotKey("https://api-prod.test", "/catalog/tracks"));
   });
});

describe("the write-time canary scan (M2)", () => {
   it("accepts a public metadata shape", () => {
      expect(passesSnapshotScan({ tracks: [{ id: "track.t", slug: "t", title: "T", summary: "s" }] })).toBe(true);
   });

   it.each(["body", "sections", "content", "markdown"])("rejects a shape carrying the %s key", (bad) => {
      expect(passesSnapshotScan({ tracks: [{ id: "track.t", [bad]: "anything" }] })).toBe(false);
   });

   it("rejects the key nested inside arrays and objects", () => {
      expect(passesSnapshotScan({ items: [{ meta: { deep: [{ body: "hidden" }] } }] })).toBe(false);
   });

   it("accepts scalars, nulls and deep-but-clean shapes", () => {
      expect(passesSnapshotScan({ items: [{ access: "free", tags: [], extra: null }] })).toBe(true);
   });

   it("rejects a shape nested beyond the scan depth: unverifiable is not clean", () => {
      const nest = (depth: number): unknown => (depth === 0 ? { leaf: "clean" } : { child: nest(depth - 1) });
      expect(passesSnapshotScan(nest(20))).toBe(false);
      expect(passesSnapshotScan(nest(9))).toBe(true);
   });
});

describe("the write-time canary scan for item bodies (M2, extended set)", () => {
   it("accepts a plain signed-out item shape, withheld false markers included", () => {
      expect(passesItemSnapshotScan({ sections: [{ id: "s", links: [{ withheld: false, target: "t" }] }], sections_withheld: false })).toBe(true);
   });

   it.each(["withheld", "sections_withheld"])("rejects a truthy %s marker at any depth", (marker) => {
      expect(passesItemSnapshotScan({ sections: [{ id: "s", deep: [{ links: [{ [marker]: true }] }] }] })).toBe(false);
   });

   it("rejects an item shape nested beyond the scan depth: unverifiable is not clean", () => {
      const nest = (depth: number): unknown => (depth === 0 ? { leaf: "clean" } : { child: nest(depth - 1) });
      expect(passesItemSnapshotScan(nest(20))).toBe(false);
      expect(passesItemSnapshotScan(nest(9))).toBe(true);
   });
});

describe("the in-memory binding", () => {
   it("round-trips an entry and forgets it on delete", async () => {
      const store = snapshotStore();
      await store.write("k1", { body: { x: 1 }, storedAt: 1 });
      expect(await store.read("k1")).toEqual({ body: { x: 1 }, storedAt: 1 });
      await store.delete("k1");
      expect(await store.read("k1")).toBeUndefined();
   });

   it("bounds the entry count, evicting the oldest first (M5)", async () => {
      const store = snapshotStore();
      await store.clear();
      for (let i = 0; i < SNAPSHOT_MAX_ENTRIES + 4; i++) {
         await store.write(`bound-${i}`, { body: i, storedAt: i });
      }
      expect(await store.read("bound-0")).toBeUndefined();
      expect(await store.read(`bound-${SNAPSHOT_MAX_ENTRIES + 3}`)).toBeDefined();
      await store.clear();
   });

   it("refreshes recency on write: an entry in use is never the one evicted, however many others pass through", async () => {
      const store = snapshotStore();
      await store.clear();
      await store.write("shared", { body: "the Track list", storedAt: 0 });
      // Traffic interleaves: every few single-visit item reads, a shared read succeeds again and rewrites
      // its copy. The refresh keeps it within the last 64 writes forever, so it is never the one evicted.
      for (let i = 0; i < SNAPSHOT_MAX_ENTRIES * 3; i++) {
         await store.write(`crowd-${i}`, { body: i, storedAt: i });
         if (i % 8 === 0) await store.write("shared", { body: "the Track list", storedAt: i });
      }
      expect(await store.read("shared")).toBeDefined();
      expect(await store.read("crowd-0")).toBeUndefined();
      // And the control: written once and never refreshed, an entry is gone after 64 later writes.
      await store.write("once", { body: 1, storedAt: 0 });
      for (let i = 0; i < SNAPSHOT_MAX_ENTRIES; i++) await store.write(`later-${i}`, { body: i, storedAt: i });
      expect(await store.read("once")).toBeUndefined();
      await store.clear();
   });
});

describe("the purge marker, shared by every instance over one store", () => {
   it("a write from a pre-purge read landing late is dead on both instances; a post-purge copy is live on both", async () => {
      const { MemorySnapshotStore, readLiveSnapshot } = await import("./snapshot");
      const backing = { entries: new Map(), purgeTime: undefined };
      const instanceA = new MemorySnapshotStore(backing);
      const instanceB = new MemorySnapshotStore(backing);
      const beforePurge = Date.now() - 1000;
      // Instance A purges: the store is emptied and the marker is written into the store itself, not one
      // instance's memory — exactly what the operator endpoint owes a second or a cold instance.
      await instanceA.clear();
      await instanceA.writePurgeTime(Date.now());
      // The late write from a read that began before the purge lands through instance B — the network-binding
      // race — and is dead on arrival on both, because both read the same marker beside the entry.
      await instanceB.write("key-1", { body: { x: 1 }, storedAt: Date.now(), verifiedAt: beforePurge });
      expect(await readLiveSnapshot(instanceA, "key-1")).toBeUndefined();
      expect(await readLiveSnapshot(instanceB, "key-1")).toBeUndefined();
      // A copy whose read began after the purge is as live as any other, on both.
      await instanceB.write("key-2", { body: { x: 1 }, storedAt: Date.now(), verifiedAt: Date.now() });
      expect((await readLiveSnapshot(instanceA, "key-2"))?.storedAt).toBeTypeOf("number");
      expect((await readLiveSnapshot(instanceB, "key-2"))?.storedAt).toBeTypeOf("number");
   });

   it("fails closed when the marker cannot be read: no entry serves what it cannot judge", async () => {
      const { MemorySnapshotStore, readLiveSnapshot } = await import("./snapshot");
      const backing = { entries: new Map(), purgeTime: undefined };
      const instance = new MemorySnapshotStore(backing);
      await instance.write("key-1", { body: { x: 1 }, storedAt: Date.now(), verifiedAt: Date.now() });
      const broken = {
         read: (key: string) => instance.read(key),
         write: () => Promise.resolve(),
         delete: () => Promise.resolve(),
         clear: () => Promise.resolve(),
         readPurgeTime: () => Promise.reject(new Error("store unreachable")),
         writePurgeTime: () => Promise.resolve(),
      };
      expect(await readLiveSnapshot(broken, "key-1")).toBeUndefined();
   });

   it("never moves the marker backwards: an older purge's write landing after a newer one changes nothing", async () => {
      const { MemorySnapshotStore } = await import("./snapshot");
      const backing = { entries: new Map(), purgeTime: undefined };
      const instance = new MemorySnapshotStore(backing);
      await instance.writePurgeTime(200);
      await instance.writePurgeTime(100);
      expect(await instance.readPurgeTime()).toBe(200);
      await instance.writePurgeTime(300);
      expect(await instance.readPurgeTime()).toBe(300);
   });
});
