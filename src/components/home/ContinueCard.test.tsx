import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { forgetItemStateAvailability } from "@/components/prepare/reader/itemStateAvailable";
import { forgetCompletions } from "@/components/track/completionCache";
import { ContinueCard } from "./ContinueCard";

const auth = vi.hoisted(() => ({ user: null as { email: string } | null, loading: false }));
const api = vi.hoisted(() => ({ getFeatures: vi.fn(), getRecent: vi.fn(), getItemState: vi.fn(), getCompleted: vi.fn(), loadSearchIndex: vi.fn() }));
vi.mock("@/hooks/use-auth", () => ({ useAuth: () => ({ ...auth }) }));
vi.mock("@/lib/prep/client", () => ({ createPrepClient: () => api }));
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({ auth: { getSession: async () => ({ data: { session: { access_token: "token-learner" } } }) } }) }));
vi.mock("@/lib/search/indexClient", () => ({ loadSearchIndex: api.loadSearchIndex }));

const item = { content_id: "problem.p", completed_at: null, last_visited_at: "2026-01-01T00:00:00Z", bookmarked_at: null, note: null, version: 1 };

beforeEach(() => {
   forgetItemStateAvailability();
   forgetCompletions();
   vi.clearAllMocks();
   auth.user = { email: "learner@example.test" };
   auth.loading = false;
   document.cookie = "sb-test-auth-token.0=; max-age=0";
   api.getFeatures.mockResolvedValue({ status: "ok", data: { item_state_available: true } });
   api.getRecent.mockResolvedValue({ status: "ok", data: { items: [item], total: 1, limit: 5, offset: 0 } });
   api.getCompleted.mockResolvedValue({ status: "notFound" });
   api.loadSearchIndex.mockResolvedValue({
      items: [
         {
            content_id: "problem.p",
            type: "problem",
            title: "Design a feed",
            href: "/problems/p",
            placements: [{ track_slug: "genai-system-design", track_title: "GenAI System Design", primary: false }],
         },
      ],
      tracks: [{ slug: "genai-system-design", title: "GenAI System Design", modules: [{ key: "m1", title: "One", items: ["problem.p"] }] }],
   });
});

const card = () => screen.queryByRole("region", { name: "Continue learning" });

describe("ContinueCard", () => {
   it("shows the last visited Problem with its Track and position", async () => {
      render(<ContinueCard apiUrl="http://api.test" />);
      expect(await screen.findByRole("heading", { name: "Design a feed" })).toBeInTheDocument();
      expect(card()).toHaveAttribute("data-track", "violet");
      expect(card()).toHaveTextContent("GenAI");
      expect(card()).toHaveTextContent("Module 1 · Practice");
      expect(screen.getByRole("link", { name: "Continue practicing" })).toHaveAttribute("href", "/problems/p");
      expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
      expect(api.getRecent).toHaveBeenCalledWith({ limit: 5, offset: 0 });
   });

   it("offers an unfinished step even when newer Knowledge visits fill the first page", async () => {
      // CT-02 review: Knowledge visits enter the recent list newest-first; five of them must not hide Continue.
      const knowledge = (n: number) => ({ ...item, content_id: `knowledge.k${n}`, last_visited_at: `2026-01-0${n + 2}T00:00:00Z` });
      api.getRecent
         .mockResolvedValueOnce({ status: "ok", data: { items: [1, 2, 3, 4, 5].map(knowledge), total: 6, limit: 5, offset: 0 } })
         .mockResolvedValueOnce({ status: "ok", data: { items: [item], total: 6, limit: 5, offset: 5 } });
      render(<ContinueCard apiUrl="http://api.test" />);
      expect(await screen.findByRole("heading", { name: "Design a feed" })).toBeInTheDocument();
      expect(api.getRecent.mock.calls).toEqual([[{ limit: 5, offset: 0 }], [{ limit: 5, offset: 5 }]]);
   });

   it("reads no more pages once a step is in, and stops at the fourth page", async () => {
      const knowledge = (n: number) => ({ ...item, content_id: `knowledge.k${n}` });
      api.getRecent.mockImplementation(async ({ offset = 0 }: { offset?: number }) => ({
         status: "ok",
         data: { items: [1, 2, 3, 4, 5].map((n) => knowledge(offset + n)), total: 30, limit: 5, offset },
      }));
      const { container } = render(<ContinueCard apiUrl="http://api.test" />);
      await new Promise((resolve) => setTimeout(resolve, 500));
      expect(api.getRecent).toHaveBeenCalledTimes(4);
      expect(container).toBeEmptyDOMElement();
   });

   it("shows the Track's progress once the completed list is read, page by page", async () => {
      const page = (ids: string[]) => ({ status: "ok", data: { items: ids.map((content_id) => ({ ...item, content_id })), total: 2, limit: 100, offset: 0 } });
      api.getCompleted.mockResolvedValueOnce(page(["lesson.elsewhere"])).mockResolvedValueOnce(page(["problem.other"]));
      render(<ContinueCard apiUrl="http://api.test" />);
      const bar = await screen.findByRole("progressbar", { name: "Track progress" });
      expect(bar).toHaveAttribute("aria-valuetext", "0 of 1 step completed");
      expect(card()).toHaveTextContent("0 of 1");
      // Both pages are sent as the learner who started the read.
      expect(api.getCompleted.mock.calls).toEqual([[{ limit: 100, offset: 0 }, "token-learner"], [{ limit: 100, offset: 1 }, "token-learner"]]);
   });

   it("says a finished Track is complete and links to it", async () => {
      api.getRecent.mockResolvedValue({ status: "ok", data: { items: [{ ...item, completed_at: "2026-01-01T00:00:00Z" }], total: 1, limit: 5, offset: 0 } });
      api.getCompleted.mockResolvedValue({ status: "ok", data: { items: [item], total: 1, limit: 100, offset: 0 } });
      render(<ContinueCard apiUrl="http://api.test" />);
      expect(await screen.findByRole("heading", { name: "GenAI System Design" })).toBeInTheDocument();
      expect(card()).toHaveTextContent("Track complete");
      expect(screen.getByRole("link", { name: "Open the Track" })).toHaveAttribute("href", "/tracks/genai-system-design");
      expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "1");
   });

   it("holds its place while sign-in is being confirmed, only for a visitor with a stored session", () => {
      auth.user = null;
      auth.loading = true;
      const signedOut = render(<ContinueCard apiUrl="http://api.test" />);
      expect(signedOut.container).toBeEmptyDOMElement();
      signedOut.unmount();

      document.cookie = "sb-test-auth-token.0=base64-x";
      const returning = render(<ContinueCard apiUrl="http://api.test" />);
      expect(returning.container.querySelector("[data-continue-pending]")).toBeInTheDocument();
      expect(api.getFeatures).not.toHaveBeenCalled();
      auth.loading = false;
      returning.rerender(<ContinueCard apiUrl="http://api.test" />);
      expect(returning.container).toBeEmptyDOMElement();
   });

   it("renders and reads nothing for a signed-out visitor", () => {
      auth.user = null;
      const { container } = render(<ContinueCard apiUrl="http://api.test" />);
      expect(container).toBeEmptyDOMElement();
      expect(api.getFeatures).not.toHaveBeenCalled();
      expect(api.loadSearchIndex).not.toHaveBeenCalled();
   });

   it.each([
      ["item state is off", () => api.getFeatures.mockResolvedValue({ status: "ok", data: { item_state_available: false } })],
      ["nothing was visited", () => api.getRecent.mockResolvedValue({ status: "ok", data: { items: [], total: 0, limit: 5, offset: 0 } })],
   ])("is absent, and reads no index, when %s", async (_name, arrange) => {
      arrange();
      const { container } = render(<ContinueCard apiUrl="http://api.test" />);
      await vi.waitFor(() => expect(container).toBeEmptyDOMElement());
      expect(api.loadSearchIndex).not.toHaveBeenCalled();
   });

   it("is absent and logs when a read fails", async () => {
      const logged = vi.spyOn(console, "error").mockImplementation(() => {});
      api.loadSearchIndex.mockRejectedValue(new Error("down"));
      const { container } = render(<ContinueCard apiUrl="http://api.test" />);
      await vi.waitFor(() => expect(container).toBeEmptyDOMElement());
      expect(logged).toHaveBeenCalled();
      logged.mockRestore();
   });
});
