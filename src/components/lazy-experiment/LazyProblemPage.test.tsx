import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CatalogLazyItem } from "@/lib/catalog/types";

const getSession = vi.fn();
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({ auth: { getSession } }) }));
vi.mock("@/app/_catalog/ProblemPage", () => ({
   ProblemPage: ({ item }: { item: { sections: { id: string }[] } }) => <div data-testid="sections">{item.sections.map(({ id }) => id).join(",")}</div>,
}));

import { LazyProblemPage } from "./LazyProblemPage";

const section = (id: string) => ({ id, type: "prompt", title: null, body: { format: "markdown@1" as const, text: id } });

const MANIFEST: CatalogLazyItem = {
   id: "problem.split",
   type: "problem",
   slug: "split",
   title: "Synthetic",
   summary: "Synthetic.",
   tags: [],
   category: null,
   difficulty: null,
   level: null,
   access: "free",
   sections_withheld: false,
   spine: null,
   initial_chunk: "frame",
   initial_sections: [section("prompt")],
   chunks: [
      { id: "design", section_ids: ["design"] },
      { id: "depth_and_trade_offs", section_ids: ["deep-dive"] },
   ],
   content_version: "v1",
};

const fetchMock = vi.fn();

const props = { manifest: MANIFEST, navigation: null, stayOnDeployment: false, apiUrl: "https://api.test", variant: "progressive" as const };

beforeEach(() => {
   vi.stubGlobal("fetch", fetchMock);
   fetchMock.mockReset();
   getSession.mockReset();
   getSession.mockResolvedValue({ data: { session: { access_token: "tok" } } });
});

const reply = (status: number, body: unknown = {}) => Promise.resolve(new Response(JSON.stringify(body), { status }));

describe("LazyProblemPage", () => {
   it("reads every chunk in manifest order with the bearer token, the version pin and no cache or credentials", async () => {
      fetchMock.mockImplementation((url: string) => reply(200, { id: url.split("/chunks/")[1].split("?")[0], sections: [section("extra")] }));
      render(<LazyProblemPage {...props} />);
      await waitFor(() => expect(screen.getByTestId("sections").textContent).toBe("prompt,extra,extra"));
      const [url, init] = fetchMock.mock.calls[0];
      expect(url).toBe("https://api.test/catalog/items/problem/split/chunks/design?version=v1");
      expect(new Headers(init.headers).get("Authorization")).toBe("Bearer tok");
      expect(init.cache).toBe("no-store");
      expect(init.credentials).toBe("omit");
   });

   it("skips a withheld-or-unknown 404 chunk without a note and still completes", async () => {
      fetchMock.mockImplementation((url: string) => (url.includes("design") ? reply(404) : reply(200, { id: "depth_and_trade_offs", sections: [section("deep")] })));
      render(<LazyProblemPage {...props} />);
      await waitFor(() => expect(screen.getByTestId("sections").textContent).toBe("prompt,deep"));
      expect(screen.queryByRole("status")).not.toBeInTheDocument();
   });

   it("stops fail-closed on a 409 rather than mixing versions", async () => {
      fetchMock.mockImplementation((url: string) => (url.includes("design") ? reply(409) : reply(200, { id: "depth_and_trade_offs", sections: [section("late")] })));
      render(<LazyProblemPage {...props} />);
      await waitFor(() => expect(screen.getByRole("status").textContent).toContain("changed while it was loading"));
      // The first chunk answered stale, so the second is never even requested in the progressive variant.
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(screen.getByTestId("sections").textContent).toBe("prompt");
   });

   it("says when a chunk could not load instead of omitting it silently", async () => {
      fetchMock.mockImplementation(() => Promise.reject(new Error("offline")));
      render(<LazyProblemPage {...props} />);
      await waitFor(() => expect(screen.getByRole("status").textContent).toContain("could not be loaded"));
   });

   it("keeps the composition in manifest order when the prefetch answers arrive out of order", async () => {
      fetchMock.mockImplementation((url: string) =>
         url.includes("design")
            ? new Promise<Response>((resolve) => {
                  setTimeout(() => resolve(new Response(JSON.stringify({ id: "design", sections: [section("design")] }))), 30);
              })
            : reply(200, { id: "depth_and_trade_offs", sections: [section("deep")] })
      );
      render(<LazyProblemPage {...props} variant="prefetch" />);
      await waitFor(() => expect(screen.getByTestId("sections").textContent).toBe("prompt,design,deep"));
      // Both reads were in flight together: the second started before the first answered.
      expect(fetchMock).toHaveBeenCalledTimes(2);
   });

   it("rejects a chunk whose section body is not markdown@1", async () => {
      const bad = { id: "design", type: "prompt", title: null, body: { format: "html", text: "x" } };
      fetchMock.mockImplementation((url: string) => (url.includes("design") ? reply(200, { id: "design", sections: [bad] }) : reply(200, { id: "depth_and_trade_offs", sections: [section("deep")] })));
      render(<LazyProblemPage {...props} />);
      await waitFor(() => expect(screen.getByRole("status").textContent).toContain("could not be loaded"));
      expect(screen.getByTestId("sections").textContent).toBe("prompt");
   });

   it("rejects a chunk with a malformed link or missing title field shape", async () => {
      const badLink = { id: "design", type: "prompt", title: null, link: { target: "knowledge.x", withheld: true }, body: { format: "markdown@1", text: "x" } };
      fetchMock.mockImplementation((url: string) => (url.includes("design") ? reply(200, { id: "design", sections: [badLink] }) : reply(200, { id: "depth_and_trade_offs", sections: [section("deep")] })));
      render(<LazyProblemPage {...props} />);
      await waitFor(() => expect(screen.getByRole("status").textContent).toContain("could not be loaded"));
      expect(screen.getByTestId("sections").textContent).toBe("prompt");
   });

   describe("onopen variant", () => {
      let observers: { callback: IntersectionObserverCallback; elements: Element[] }[];
      class MockIntersectionObserver {
         constructor(callback: IntersectionObserverCallback) {
            observers.push({ callback, elements: [] });
         }
         observe(element: Element) {
            observers[observers.length - 1]?.elements.push(element);
         }
         unobserve() {}
         disconnect() {}
      }
      const intersect = () => {
         for (const observer of observers) {
            observer.callback([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver);
         }
      };

      beforeEach(() => {
         observers = [];
         vi.stubGlobal("IntersectionObserver", MockIntersectionObserver);
      });

      it("reads nothing until the reader's progress reaches the end of the content", async () => {
         fetchMock.mockImplementation((url: string) => reply(200, { id: url.split("/chunks/")[1].split("?")[0], sections: [section("extra")] }));
         render(<LazyProblemPage {...props} variant="onopen" />);
         // Mounted and settled — and not a single chunk has been asked for.
         await new Promise((resolve) => setTimeout(resolve, 50));
         expect(fetchMock).not.toHaveBeenCalled();
         expect(screen.getByTestId("sections").textContent).toBe("prompt");
         // Reaching the end of the rendered content asks for the first chunk, in spine order.
         intersect();
         await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
         expect(fetchMock.mock.calls[0][0]).toContain("/chunks/design?");
      });

      it("loads everything at once when the reader arrives through a deep link", async () => {
         const originalHash = window.location.hash;
         window.location.hash = "#design";
         fetchMock.mockImplementation((url: string) => reply(200, { id: url.split("/chunks/")[1].split("?")[0], sections: [section("extra")] }));
         render(<LazyProblemPage {...props} variant="onopen" />);
         await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
         window.location.hash = originalHash;
      });

      it("waits for an in-flight read before deciding completion when navigation escalates", async () => {
         let slowResolve: (response: Response) => void = () => undefined;
         fetchMock.mockImplementation((url: string) =>
            url.includes("design")
               ? new Promise<Response>((resolve) => {
                     slowResolve = resolve;
                 })
               : reply(200, { id: "depth_and_trade_offs", sections: [section("deep")] })
         );
         render(<LazyProblemPage {...props} variant="onopen" />);
         // Reader progress starts the slow first chunk; navigation escalates before it answers.
         intersect();
         await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
         window.location.hash = "#deep-dive";
         window.dispatchEvent(new Event("hashchange"));
         await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
         // The fast second chunk settles — but nothing may be decided while the first is in flight.
         await new Promise((resolve) => setTimeout(resolve, 50));
         expect(screen.queryByRole("status")).not.toBeInTheDocument();
         // The slow first chunk then answers stale: the terminal state is stale, never complete.
         slowResolve(new Response(JSON.stringify({ error: "stale" }), { status: 409 }));
         await waitFor(() => expect(screen.getByRole("status").textContent).toContain("changed while it was loading"));
         window.location.hash = "";
      });
   });
});
