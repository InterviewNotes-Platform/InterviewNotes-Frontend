import { beforeEach, describe, expect, it, vi } from "vitest";

const store = vi.hoisted(() => ({ purge: vi.fn() }));
vi.mock("@/lib/catalog/snapshot", () => ({ purgeSnapshotStore: store.purge }));
const revalidateTag = vi.hoisted(() => vi.fn());
vi.mock("next/cache", () => ({ revalidateTag }));

import { POST } from "./route";

const SECRET = "synthetic-purge-secret";
const post = (authorization?: string) =>
   POST(new Request("http://localhost/api/snapshots/purge", { method: "POST", headers: authorization ? { authorization } : {} }));

beforeEach(() => {
   revalidateTag.mockReset();
   store.purge.mockReset().mockResolvedValue(undefined);
   vi.stubEnv("SNAPSHOT_PURGE_SECRET", SECRET);
});

describe("POST /api/snapshots/purge", () => {
   it("empties the store for the bearer of the configured secret and answers 204", async () => {
      const response = await post(`Bearer ${SECRET}`);
      expect(response.status).toBe(204);
      expect(store.purge).toHaveBeenCalledTimes(1);
   });

   it("expires the framework cache tag with the store, so the next read is a blocking miss, never the purged body", async () => {
      expect((await post(`Bearer ${SECRET}`)).status).toBe(204);
      expect(revalidateTag).toHaveBeenCalledWith("catalog-shareable-public", { expire: 0 });
   });

   it("expires nothing when the bearer is wrong", async () => {
      expect((await post("Bearer wrong")).status).toBe(401);
      expect(revalidateTag).not.toHaveBeenCalled();
   });

   it("is a plain 404 where no secret is configured, exactly like a route never written", async () => {
      vi.stubEnv("SNAPSHOT_PURGE_SECRET", "");
      expect((await post(`Bearer ${SECRET}`)).status).toBe(404);
      expect(store.purge).not.toHaveBeenCalled();
   });

   it.each([
      ["no header", undefined],
      ["the wrong secret", "Bearer wrong"],
      ["a scheme that is not Bearer", SECRET],
   ])("answers 401 and purges nothing with %s", async (_, authorization) => {
      expect((await post(authorization)).status).toBe(401);
      expect(store.purge).not.toHaveBeenCalled();
   });

   it("answers 500 when the store fails to empty: an invalidation that did not happen must not look done", async () => {
      store.purge.mockRejectedValueOnce(new Error("blob store unreachable"));
      expect((await post(`Bearer ${SECRET}`)).status).toBe(500);
   });
});
