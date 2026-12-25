import { beforeEach, describe, expect, it, vi } from "vitest";

// next/cache's unstable_cache, mocked to the documented contract the module relies on: resolutions are cached and
// shared, rejections are never cached. What these tests pin is that the module itself never catches a partial build
// into a cached success — the all-or-nothing property is the module's own.
const cacheStore = new Map<string, Promise<unknown>>();
vi.mock("next/cache", () => ({
   unstable_cache: (fn: (...args: unknown[]) => unknown, keyParts: string[]) => {
      const key = keyParts.join("|");
      return (...args: unknown[]) => {
         const existing = cacheStore.get(key);
         if (existing) return existing;
         // The production cache serializes what it stores: the resolution mirrors that round trip, so a shape
         // that does not survive serialization (a Map, say) fails here exactly as it fails in production.
         const pending = Promise.resolve()
            .then(() => fn(...args))
            .then((value) => JSON.parse(JSON.stringify(value)));
         cacheStore.set(key, pending);
         pending.catch(() => cacheStore.delete(key));
         return pending;
      };
   },
}));

const listTracks = vi.fn();
const getTrack = vi.fn();
vi.mock("./client", () => ({
   listCatalogTracks: (...args: unknown[]) => listTracks(...args),
   getCatalogTrack: (...args: unknown[]) => getTrack(...args),
}));

import { orientationHome, orientationLookup, orientationTrack } from "./orientation";

function track(slug: string, items: { id: string; primary?: boolean }[], moduleKey = "m1") {
   return {
      id: `track.${slug}`,
      slug,
      title: `Track ${slug}`,
      summary: "Synthetic track",
      modules: [
         {
            key: moduleKey,
            title: "Module",
            position: 1,
            items: items.map(({ id, primary }) => ({
               id,
               type: "lesson",
               slug: id.replace("lesson.", ""),
               title: `Title of ${id}`,
               access: "free",
               primary: primary ?? false,
            })),
         },
      ],
   };
}

function reply(data: unknown) {
   return { status: "ok" as const, data };
}

beforeEach(() => {
   cacheStore.clear();
   listTracks.mockReset();
   getTrack.mockReset();
   vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("orientation lookup (S-LSN-18, F-1 revised)", () => {
   it("a partial build is never cached: a failed outline read means the next call builds again", async () => {
      listTracks.mockResolvedValue(reply({ tracks: [{ slug: "alpha" }, { slug: "beta" }] }));
      getTrack.mockImplementation(async (slug: string) => (slug === "alpha" ? reply(track("alpha", [{ id: "lesson.one" }])) : { status: "unavailable", reason: "upstream" }));
      await expect(orientationLookup()).rejects.toThrow();
      const firstReads = getTrack.mock.calls.length;
      expect(firstReads).toBeGreaterThan(0);
      // The second build runs the reads again: nothing of the partial answer was kept.
      getTrack.mockImplementation(async () => reply(track("alpha", [{ id: "lesson.one" }])));
      listTracks.mockResolvedValue(reply({ tracks: [{ slug: "alpha" }] }));
      const lookup = await orientationLookup();
      expect(lookup["lesson.one"]).toHaveLength(1);
      expect(getTrack.mock.calls.length).toBeGreaterThan(firstReads);
   });

   it("a render waiting past the cutoff gets null, and the finished build still fills the cache for the next one", async () => {
      listTracks.mockResolvedValue(reply({ tracks: [{ slug: "alpha" }] }));
      let release: (value: unknown) => void = () => {};
      getTrack.mockImplementation(
         () =>
            new Promise((resolve) => {
               release = resolve;
            })
      );
      const slow = await orientationTrack("lesson.one", 30);
      expect(slow).toBeNull();
      release(reply(track("alpha", [{ id: "lesson.one" }])));
      await orientationLookup();
      getTrack.mockImplementation(async () => reply(track("alpha", [{ id: "lesson.one" }])));
      const after = await orientationTrack("lesson.one", 200);
      expect(after?.slug).toBe("alpha");
   });

   it("the lookup ready but the outline read never answering still answers null at the one shared cutoff", async () => {
      listTracks.mockResolvedValue(reply({ tracks: [{ slug: "alpha" }] }));
      // The build's outline read answers at once; the direct read of the home Track never does — the page's wait
      // covers both steps together, so this render answers null at the cutoff instead of waiting on the outline.
      let calls = 0;
      getTrack.mockImplementation(() => {
         calls += 1;
         if (calls === 1) return Promise.resolve(reply(track("alpha", [{ id: "lesson.one" }])));
         return new Promise(() => {});
      });
      const start = Date.now();
      const result = await orientationTrack("lesson.one", 40);
      expect(result).toBeNull();
      expect(Date.now() - start).toBeLessThan(1000);
      expect(getTrack.mock.calls.length).toBe(2);
   });

   it("a Lesson in several Tracks follows the home rule: one primary wins, anything else is no home", async () => {
      listTracks.mockResolvedValue(reply({ tracks: [{ slug: "alpha" }, { slug: "beta" }] }));
      getTrack.mockImplementation(async (slug: string) =>
         reply(
            slug === "alpha"
               ? track("alpha", [{ id: "lesson.shared", primary: true }])
               : track("beta", [{ id: "lesson.shared" }])
         )
      );
      const placements = (await orientationLookup())["lesson.shared"];
      expect(placements).toHaveLength(2);
      expect(orientationHome(placements!)?.track).toBe("alpha");
   });

   it("two primaries or several unmarked placements determine no home; a lone unmarked one is home (F-2)", async () => {
      const two = [
         { track: "alpha", module: "m1", position: 0, primary: true },
         { track: "beta", module: "m1", position: 0, primary: true },
      ];
      expect(orientationHome(two)).toBeNull();
      const several = [
         { track: "alpha", module: "m1", position: 0, primary: false },
         { track: "beta", module: "m1", position: 0, primary: false },
      ];
      expect(orientationHome(several)).toBeNull();
      const lone = [{ track: "alpha", module: "m1", position: 0, primary: false }];
      expect(orientationHome(lone)?.track).toBe("alpha");
   });

   it("a failed lookup answers null to the page, never an error it could retry from", async () => {
      listTracks.mockResolvedValue({ status: "unavailable", reason: "upstream" });
      expect(await orientationTrack("lesson.anything", 50)).toBeNull();
   });
});
