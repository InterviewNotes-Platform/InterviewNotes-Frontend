import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const getMock = vi.fn();
const setJSONMock = vi.fn();
const deleteMock = vi.fn();
const deleteAllMock = vi.fn();
const blobsStore = () => ({ get: getMock, setJSON: setJSONMock, delete: deleteMock, deleteAll: deleteAllMock });
const getStoreMock = vi.fn<(name: string) => unknown>(blobsStore);

vi.mock("@netlify/blobs", () => ({
   getStore: (name: string) => getStoreMock(name),
}));

import { NetlifyBlobsSnapshotStore, SNAPSHOT_CHANGE_TIMEOUT_MS, netlifyBlobsSnapshotStore } from "./snapshot-netlify";

const ENTRY = { body: { tracks: [] }, storedAt: 1000 };

beforeEach(() => {
   getMock.mockResolvedValue(ENTRY);
   setJSONMock.mockResolvedValue(undefined);
   deleteMock.mockResolvedValue(undefined);
   deleteAllMock.mockResolvedValue(undefined);
});

afterEach(() => {
   vi.useRealTimers();
   vi.clearAllMocks();
});

describe("the Netlify Blobs binding", () => {
   it("gives up on a store that never answers, so a page never waits on it", async () => {
      vi.useFakeTimers();
      const stuck = () => new Promise<never>(() => {});
      getMock.mockImplementation(stuck);
      setJSONMock.mockImplementation(stuck);
      const store = new NetlifyBlobsSnapshotStore();
      const read = store.read("k");
      // An unread purge marker must still close every copy, so this one rejects.
      const marker = store.readPurgeTime().then(() => "answered", () => "closed");
      const write = store.write("k", ENTRY);
      await vi.advanceTimersByTimeAsync(SNAPSHOT_CHANGE_TIMEOUT_MS);
      expect(await read).toBeUndefined();
      expect(await marker).toBe("closed");
      await expect(write).resolves.toBeUndefined();
   });

   it("waits for a slow purge marker before writing, so a newer purge is never undone", async () => {
      vi.useFakeTimers();
      getMock.mockImplementation(() => new Promise((resolve) => setTimeout(() => resolve(2000), 3000)));
      const writing = new NetlifyBlobsSnapshotStore().writePurgeTime(1000);
      await vi.advanceTimersByTimeAsync(3000);
      await writing;
      expect(setJSONMock).toHaveBeenCalledWith("snap:v1:purge-time", 2000);
   });

   it("round-trips one entry whole, key untouched", async () => {
      const store = new NetlifyBlobsSnapshotStore();
      expect(getStoreMock).toHaveBeenCalledWith("catalog-snapshots");
      await store.write("snap:v1:production:abc", ENTRY);
      expect(setJSONMock).toHaveBeenCalledWith("snap:v1:production:abc", ENTRY);
      expect(await store.read("snap:v1:production:abc")).toEqual(ENTRY);
      expect(getMock).toHaveBeenCalledWith("snap:v1:production:abc", { type: "json", consistency: "strong" });
   });

   it("reads a missing or malformed entry as no copy at all", async () => {
      const store = new NetlifyBlobsSnapshotStore();
      getMock.mockResolvedValueOnce(null);
      expect(await store.read("k")).toBeUndefined();
      getMock.mockResolvedValueOnce({ body: {} });
      expect(await store.read("k")).toBeUndefined();
      getMock.mockResolvedValueOnce("a string, not an entry");
      expect(await store.read("k")).toBeUndefined();
   });

   it("degrades every failure to the no-copy behaviour and never throws into a catalog read", async () => {
      const store = new NetlifyBlobsSnapshotStore();
      getMock.mockRejectedValue(new Error("blobs down"));
      setJSONMock.mockRejectedValue(new Error("blobs down"));
      deleteMock.mockRejectedValue(new Error("blobs down"));
      deleteAllMock.mockRejectedValueOnce(new Error("blobs down"));
      expect(await store.read("k")).toBeUndefined();
      await expect(store.write("k", ENTRY)).resolves.toBeUndefined();
      await expect(store.delete("k")).resolves.toBeUndefined();
      // The purge is the exception, deliberately: read, write and delete run inside a visitor's catalog read,
      // but clear runs at the operator endpoint, where a swallowed failure would dress an invalidation that
      // never happened as done. It throws so the endpoint answers 500.
      await expect(store.clear()).rejects.toThrow("blobs down");
   });

   it("clears through the store's own deleteAll", async () => {
      const store = new NetlifyBlobsSnapshotStore();
      const before = deleteAllMock.mock.calls.length;
      await store.clear();
      expect(deleteAllMock.mock.calls.length - before).toBe(1);
   });

   it("constructs the shared binding once", () => {
      expect(netlifyBlobsSnapshotStore()).toBe(netlifyBlobsSnapshotStore());
   });
});

describe("the binding selection", () => {
   it("answers the hosted binding when construction succeeds, memory when it throws, decided once", async () => {
      vi.resetModules();
      const { snapshotStore } = await import("./snapshot");
      const { NetlifyBlobsSnapshotStore: freshBinding } = await import("./snapshot-netlify");
      expect(snapshotStore()).toBeInstanceOf(freshBinding);
      expect(snapshotStore()).toBe(snapshotStore());

      getStoreMock.mockImplementationOnce(() => {
         throw new Error("The environment has not been configured to use Netlify Blobs");
      });
      vi.resetModules();
      const { snapshotStore: offPlatform } = await import("./snapshot");
      const memory = offPlatform();
      expect(memory.constructor.name).not.toBe("NetlifyBlobsSnapshotStore");
      expect(offPlatform()).toBe(memory);
      vi.resetModules();
   });

   it("never touches the hosted store off-platform: a thrown construction leaves no writes behind", async () => {
      getStoreMock.mockImplementation(() => {
         throw new Error("The environment has not been configured to use Netlify Blobs");
      });
      vi.resetModules();
      const { snapshotStore } = await import("./snapshot");
      const store = snapshotStore();
      await store.write("snap:v1:local:k", ENTRY);
      expect(store.constructor.name).not.toBe("NetlifyBlobsSnapshotStore");
      expect(setJSONMock).not.toHaveBeenCalled();
      vi.resetModules();
      getStoreMock.mockImplementation(blobsStore);
   });
});
