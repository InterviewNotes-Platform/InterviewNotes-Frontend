import { describe, expect, it, vi } from "vitest";
import { memoryDiagramTitle } from "./titles";

describe("memory drawing catalog titles", () => {
   it("reads ordinary current catalog metadata by type and slug", async () => {
      const fetchImpl = vi.fn(async () => Response.json({ title: "  Synthetic title  " })) as unknown as typeof fetch;
      await expect(memoryDiagramTitle("https://api.example.test/", "problem.synthetic-memory-diagram", fetchImpl)).resolves.toBe("Synthetic title");
      expect(fetchImpl).toHaveBeenCalledWith("https://api.example.test/catalog/items/problem/synthetic-memory-diagram/meta", expect.objectContaining({ cache: "no-store", credentials: "omit" }));
   });

   it.each([404, 410])("uses the approved unavailable-diagram title on %s", async (status) => {
      const fetchImpl = vi.fn(async () => new Response("no", { status })) as unknown as typeof fetch;
      await expect(memoryDiagramTitle("https://api.example.test", "problem.secret-slug", fetchImpl)).resolves.toBe("A diagram that is not available now");
   });

   it.each([403, 500])("uses the generic title without exposing raw identifiers on %s", async (status) => {
      const fetchImpl = vi.fn(async () => new Response("no", { status })) as unknown as typeof fetch;
      await expect(memoryDiagramTitle("https://api.example.test", "problem.secret-slug", fetchImpl)).resolves.toBe("A diagram");
   });

   it("falls back on malformed identity, malformed payload and network failure", async () => {
      await expect(memoryDiagramTitle("https://api.example.test", "not-an-identity", async () => Response.json({ title: "bad" }))).resolves.toBe("A diagram");
      await expect(memoryDiagramTitle("https://api.example.test", "problem.valid", async () => Response.json({}))).resolves.toBe("A diagram");
      await expect(memoryDiagramTitle("https://api.example.test", "problem.valid", async () => {
         throw new TypeError("offline");
      })).resolves.toBe("A diagram");
   });
});
