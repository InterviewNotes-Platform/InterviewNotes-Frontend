import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { forgetItemStateAvailability } from "@/components/prepare/reader/itemStateAvailable";
import { ContinueCard } from "./ContinueCard";

const auth = vi.hoisted(() => ({ user: null as { email: string } | null }));
const api = vi.hoisted(() => ({ getFeatures: vi.fn(), getRecent: vi.fn(), getItemState: vi.fn(), loadSearchIndex: vi.fn() }));
vi.mock("@/hooks/use-auth", () => ({ useAuth: () => ({ ...auth, loading: false }) }));
vi.mock("@/lib/prep/client", () => ({ createPrepClient: () => api }));
vi.mock("@/lib/search/indexClient", () => ({ loadSearchIndex: api.loadSearchIndex }));

const item = { content_id: "problem.p", completed_at: null, last_visited_at: "2026-01-01T00:00:00Z", bookmarked_at: null, note: null, version: 1 };

beforeEach(() => {
   forgetItemStateAvailability();
   vi.clearAllMocks();
   auth.user = { email: "learner@example.test" };
   api.getFeatures.mockResolvedValue({ status: "ok", data: { item_state_available: true } });
   api.getRecent.mockResolvedValue({ status: "ok", data: { items: [item], total: 1, limit: 5, offset: 0 } });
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
      expect(screen.getByRole("link", { name: "Continue practising" })).toHaveAttribute("href", "/problems/p");
      expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
      expect(api.getRecent).toHaveBeenCalledWith({ limit: 5 });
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
