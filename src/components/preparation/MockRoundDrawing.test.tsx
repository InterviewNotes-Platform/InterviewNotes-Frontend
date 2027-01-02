import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PreparationRepository } from "@/lib/preparation/repository";
import type { MockRoundDrawingRead, MockSession } from "@/lib/preparation/types";
import { MockRoundDrawing } from "./MockRoundDrawing";

const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

const DRAWING: MockRoundDrawingRead = {
   attempt_id: "attempt-1",
   captured_at: "2026-12-21T11:45:00Z",
   capture_reason: "mock_round_end",
   graph: {
      schema: "in.arch-graph/1",
      nodes: [{ id: "n_0000000000000000000000000A", type: "service", subtype: null, label: "Web service", explanation: "", boundary: null }],
      edges: [],
      boundaries: [],
   },
   layout: { schema: "in.arch-layout/1", nodes: { n_0000000000000000000000000A: { x: 40, y: 60, w: 160, h: 80 } }, edges: {} },
   tombstones: [],
   graph_hash: "hash",
   topology_hash: "thash",
};

beforeEach(() => push.mockClear());

const sessionWithLink = (link: MockSession["link"]): MockSession => ({ link }) as never;

function repository(overrides: Partial<Record<"readMockSession" | "readMockRoundDrawing" | "continueMockRoundDrawing", unknown>>): PreparationRepository {
   return {
      readMockSession: () => Promise.resolve(sessionWithLink({ kind: "technical_practice_attempt", id: "attempt-1", created_at: "x", available: true })),
      readMockRoundDrawing: () => Promise.resolve(DRAWING),
      continueMockRoundDrawing: () => Promise.resolve({ copied_from_attempt_id: "attempt-1", attempt: { id: "attempt-2" } }),
      ...overrides,
   } as never;
}

describe("the stopped drawing of an ended round", () => {
   it("opens on the learner's action, renders the capture read-only and labels it as not the answer", async () => {
      render(<MockRoundDrawing repository={repository({})} mockSessionId="ms-1" />);
      expect(screen.queryByTestId("mock-round-drawing")).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "The drawing you stopped with" }));
      await waitFor(() => expect(screen.getByTestId("mock-round-drawing")).toBeInTheDocument());
      expect(screen.getByText(/cannot be edited here, and it is not the answer/)).toBeInTheDocument();
      expect(screen.getByTestId("mock-round-drawing").textContent).toContain("Web service");
   });

   it("never fabricates: no link or a missing capture reads as no drawing saved", async () => {
      const { unmount } = render(<MockRoundDrawing repository={repository({ readMockSession: () => Promise.resolve(sessionWithLink(null)) })} mockSessionId="ms-1" />);
      fireEvent.click(screen.getByRole("button", { name: "The drawing you stopped with" }));
      await waitFor(() => expect(screen.getByText("No drawing was saved for this round.")).toBeInTheDocument());
      unmount();
      render(<MockRoundDrawing repository={repository({ readMockRoundDrawing: () => Promise.reject(Object.assign(new Error("missing"), { status: 404 })) })} mockSessionId="ms-1" />);
      fireEvent.click(screen.getByRole("button", { name: "The drawing you stopped with" }));
      await waitFor(() => expect(screen.getByText("No drawing was saved for this round.")).toBeInTheDocument());
   });

   it("a read failure is honest and retryable", async () => {
      render(<MockRoundDrawing repository={repository({ readMockRoundDrawing: () => Promise.reject(Object.assign(new Error("down"), { status: 500 })) })} mockSessionId="ms-1" />);
      fireEvent.click(screen.getByRole("button", { name: "The drawing you stopped with" }));
      await waitFor(() => expect(screen.getByText(/could not be read/)).toBeInTheDocument());
      expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
   });

   it("continuation asks first, then navigates to the new separate attempt", async () => {
      const continued = vi.fn((_attemptId: string) => Promise.resolve({ copied_from_attempt_id: "attempt-1", attempt: { id: "attempt-2" } }));
      render(<MockRoundDrawing repository={repository({ continueMockRoundDrawing: continued })} mockSessionId="ms-1" />);
      fireEvent.click(screen.getByRole("button", { name: "The drawing you stopped with" }));
      await waitFor(() => expect(screen.getByRole("button", { name: "Continue as new practice" })).toBeInTheDocument());
      fireEvent.click(screen.getByRole("button", { name: "Continue as new practice" }));
      expect(screen.getByText(/nothing about the mock or its evaluation carries over/)).toBeInTheDocument();
      expect(continued).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole("button", { name: "Start the new attempt" }));
      await waitFor(() => expect(push).toHaveBeenCalledWith("/practice/attempts/attempt-2"));
      expect(continued.mock.calls[0][0]).toBe("attempt-1");
   });

   it("a lost answer is honestly ambiguous and the retry reuses the one key", async () => {
      let calls = 0;
      const continued = vi.fn((_attemptId: string, _options?: { idempotencyKey?: string }) => {
         calls += 1;
         if (calls === 1) return Promise.reject(Object.assign(new Error("network dropped"), {}));
         return Promise.resolve({ copied_from_attempt_id: "attempt-1", attempt: { id: "attempt-2" } });
      });
      render(<MockRoundDrawing repository={repository({ continueMockRoundDrawing: continued })} mockSessionId="ms-1" />);
      fireEvent.click(screen.getByRole("button", { name: "The drawing you stopped with" }));
      await waitFor(() => expect(screen.getByRole("button", { name: "Continue as new practice" })).toBeInTheDocument());
      fireEvent.click(screen.getByRole("button", { name: "Continue as new practice" }));
      fireEvent.click(screen.getByRole("button", { name: "Start the new attempt" }));
      // An unknown failure never claims nothing was created.
      await waitFor(() => expect(screen.getByText(/may already exist/)).toBeInTheDocument());
      expect(screen.queryByText(/not created/)).toBeNull();
      // The retry goes through the same confirm and reuses the one minted key.
      fireEvent.click(screen.getByRole("button", { name: "Continue as new practice" }));
      fireEvent.click(screen.getByRole("button", { name: "Start the new attempt" }));
      await waitFor(() => expect(push).toHaveBeenCalledWith("/practice/attempts/attempt-2"));
      expect(continued).toHaveBeenCalledTimes(2);
      const first = continued.mock.calls[0][1] as { idempotencyKey?: string };
      const second = continued.mock.calls[1][1] as { idempotencyKey?: string };
      expect(first.idempotencyKey).toBeTruthy();
      expect(second.idempotencyKey).toBe(first.idempotencyKey);
   });

   it("a refused continuation says so and creates nothing", async () => {
      render(
         <MockRoundDrawing
            repository={repository({ continueMockRoundDrawing: () => Promise.reject(Object.assign(new Error("conflict"), { code: "attempt_limit_reached" })) })}
            mockSessionId="ms-1"
         />
      );
      fireEvent.click(screen.getByRole("button", { name: "The drawing you stopped with" }));
      await waitFor(() => expect(screen.getByRole("button", { name: "Continue as new practice" })).toBeInTheDocument());
      fireEvent.click(screen.getByRole("button", { name: "Continue as new practice" }));
      fireEvent.click(screen.getByRole("button", { name: "Start the new attempt" }));
      await waitFor(() => expect(screen.getByText(/too many practice attempts open/)).toBeInTheDocument());
      expect(push).not.toHaveBeenCalled();
   });
});
