import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const getSession = vi.fn();
vi.mock("@/lib/supabase/server", () => ({
   createClient: async () => ({ auth: { getSession } }),
}));

import { getCatalogLazyChunk, getCatalogLazyItem } from "./client";

const SECTION = {
   id: "prompt",
   type: "prompt",
   title: null,
   spine_position: "frame",
   link: null,
   dimension: null,
   body: { format: "markdown@1", text: "Synthetic prompt." },
};

const MANIFEST = {
   id: "problem.split",
   type: "problem",
   slug: "split",
   title: "Synthetic Problem",
   summary: "Synthetic test fixture",
   tags: [],
   category: "system_design",
   difficulty: "medium",
   level: null,
   access: "free",
   sections_withheld: true,
   spine: [{ position: "frame", kind: "interview_stage", withheld: false }],
   initial_chunk: "frame",
   initial_sections: [SECTION],
   chunks: [{ id: "design", section_ids: ["design"] }],
   content_version: "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
};

function reply(status: number, body: unknown = {}) {
   return new Response(JSON.stringify(body), { status });
}

const fetchMock = vi.fn();

beforeEach(() => {
   process.env.API_URL = "https://api.test/";
   getSession.mockResolvedValue({ data: { session: { access_token: "tok" } } });
   vi.stubGlobal("fetch", fetchMock);
   vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
   vi.unstubAllGlobals();
   vi.restoreAllMocks();
   fetchMock.mockReset();
   getSession.mockReset();
});

describe("lazy catalog experiment client", () => {
   it("returns a valid lazy manifest with its session and no cache", async () => {
      fetchMock.mockResolvedValue(reply(200, MANIFEST));
      expect(await getCatalogLazyItem("problem", "split")).toEqual({ status: "ok", data: MANIFEST });
      const [url, init] = fetchMock.mock.calls[0];
      expect(url).toBe("https://api.test/catalog/items/problem/split/lazy");
      expect(init.headers).toEqual({ Authorization: "Bearer tok" });
      expect(init.cache).toBe("no-store");
   });

   it("returns a valid chunk and encodes its id", async () => {
      const chunk = { id: "design", sections: [SECTION] };
      fetchMock.mockResolvedValue(reply(200, chunk));
      expect(await getCatalogLazyChunk("problem", "split", "design/depth", "version token")).toEqual({ status: "ok", data: chunk });
      expect(fetchMock.mock.calls[0][0]).toBe("https://api.test/catalog/items/problem/split/chunks/design%2Fdepth?version=version%20token");
   });

   it("rejects a malformed manifest rather than rendering unnamed sections", async () => {
      fetchMock.mockResolvedValue(reply(200, { ...MANIFEST, chunks: [{ id: "design" }] }));
      expect(await getCatalogLazyItem("problem", "split")).toEqual({ status: "unavailable", cause: "malformed" });
   });

   it("maps a withheld or unknown chunk 404 to notFound", async () => {
      fetchMock.mockResolvedValue(reply(404, { detail: "Chunk not found" }));
      expect(await getCatalogLazyChunk("problem", "split", "reference_solution", "version")).toEqual({ status: "notFound" });
   });
});
