import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const getMock = vi.fn();
const setJSONMock = vi.fn();
const deleteMock = vi.fn();
const deleteAllMock = vi.fn();
const blobsStore = () => ({ get: getMock, setJSON: setJSONMock, delete: deleteMock, deleteAll: deleteAllMock });
const getStoreMock: (name: string) => unknown = vi.fn(blobsStore);

vi.mock("@netlify/blobs", () => ({
   getStore: (name: string) => getStoreMock(name),
}));

import { NetlifyBlobsSnapshotStore, netlifyBlobsSnapshotStore } from "./snapshot-netlify";

const ENTRY = { body: { tracks: [] }, storedAt: 1000 };

beforeEach(() => {
   getMock.mockResolvedValue(ENTRY);
   setJSONMock.mockResolvedValue(undefined);
   deleteMock.mockResolvedValue(undefined);
   deleteAllMock.mockResolvedValue(undefined);
});

afterEach(() => {
   vi.clearAllMocks();
});

describe("the Netlify Blobs binding", () => {
   it("round-trips one entry whole, key untouched", async () => {
      const store = new NetlifyBlobsSnapshotStore();
      expect(getStoreMock).toHaveBeenCalledWith("catalog-snapshots");
      await store.write("snap:v1:production:abc", ENTRY);
      expect(setJSONMock).toHaveBeenCalledWith("snap:v1:production:abc", ENTRY);
      expect(await store.read("snap:v1:production:abc")).toEqual(ENTRY);
      expect(getMock).toHaveBeenCalledWith("snap:v1:production:abc", { type: "json" });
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
      deleteAllMock.mockRejectedValue(new Error("blobs down"));
      expect(await store.read("k")).toBeUndefined();
      await expect(store.write("k", ENTRY)).resolves.toBeUndefined();
      await expect(store.delete("k")).resolves.toBeUndefined();
      await expect(store.clear()).resolves.toBeUndefined();
   });

   it("clears through the store's own deleteAll", async () => {
      const store = new NetlifyBlobsSnapshotStore();
      await store.clear();
      expect(deleteAllMock).toHaveBeenCalledTimes(1);
   });

   it("constructs the shared binding once", () => {
      expect(netlifyBlobsSnapshotStore()).toBe(netlifyBlobsSnapshotStore());
   });
});

describe("the binding selection", () => {
   it("answers the hosted binding only inside the Netlify runtime, memory everywhere else", async () => {
      const { snapshotStore } = await import("./snapshot");
      const memory = snapshotStore();
      expect(memory).not.toBeInstanceOf(NetlifyBlobsSnapshotStore);
      process.env.NETLIFY = "true";
      try {
         expect(snapshotStore()).toBeInstanceOf(NetlifyBlobsSnapshotStore);
      } finally {
         delete process.env.NETLIFY;
      }
      expect(snapshotStore()).toBe(memory);
   });
});
