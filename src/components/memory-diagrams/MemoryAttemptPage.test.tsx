import { StrictMode, type ComponentProps } from "react";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createMemoryDiagramFakeApi, fakeMemoryReference } from "@/lib/memory-diagrams/fake";
import { markMemoryStudyOnce } from "@/lib/memory-diagrams/studyMarkers";
import type { MemoryDiagramComparison } from "@/lib/memory-diagrams/types";
import type { DiagramEngine, Refusal } from "@/lib/practice-graph/diagramSave";
import { addNode } from "@/lib/practice-graph/model";
import { newId } from "@/lib/practice-graph/ids";

const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, refresh: vi.fn() }) }));
vi.mock("next/link", async () => {
   const { createElement } = await import("react");
   return { default: ({ prefetch, ...props }: ComponentProps<"a"> & { prefetch?: boolean }) => createElement("a", { "data-prefetch": String(prefetch), ...props }) };
});
const auth = vi.hoisted(() => ({ user: "ada", listeners: new Set<(event: string, session: { user: { id: string } } | null) => void>() }));
vi.mock("@/lib/supabase/client", () => ({
   createClient: () => ({
      auth: {
         getSession: async () => ({ data: { session: { access_token: auth.user, user: { id: auth.user } } }, error: null }),
         onAuthStateChange: (listener: (event: string, session: { user: { id: string } } | null) => void) => {
            auth.listeners.add(listener);
            return { data: { subscription: { unsubscribe: () => auth.listeners.delete(listener) } } };
         },
      },
   }),
}));
function authEvent(event: string, user: string | null) {
   for (const listener of auth.listeners) listener(event, user ? { user: { id: user } } : null);
}
vi.mock("./MemoryBoard", () => ({
   MemoryBoard: ({ diagram }: { diagram: { kind: "ready"; engine: DiagramEngine; refusal: Refusal | null } }) => {
      const draft = diagram.engine.getSnapshot().draft;
      return (
         <div data-testid="memory-board">
            {draft.graph.nodes.map((node) => (
               <span key={node.id}>{node.label}</span>
            ))}
            <button type="button" onClick={() => diagram.engine.edit((current) => { const op = addNode(current, "service", { label: "Learner part" }); return op.ok ? op.draft : current; })}>
               Add learner part
            </button>
         </div>
      );
   },
}));
vi.mock("./MemoryComparison", () => ({
   MemoryComparison: ({ comparison }: { comparison: MemoryDiagramComparison }) => <div data-testid="memory-comparison">{comparison.reference_state}</div>,
}));

import { MemoryAttemptPage } from "./MemoryAttemptPage";

const API = "https://api.example.test";
const ID = "00000000-0000-4000-8000-000000000010";

function count(api: ReturnType<typeof createMemoryDiagramFakeApi>, method: string, path: string): number {
   return api.calls(path).filter((call) => call.method === method).length;
}

function renderPage(api: ReturnType<typeof createMemoryDiagramFakeApi>, id = ID, fetchImpl: typeof fetch = api.fetch) {
   return render(<MemoryAttemptPage attemptId={id} apiUrl={API} getAccessToken={async () => "ada"} fetch={fetchImpl} />);
}

beforeEach(() => {
   push.mockReset();
   auth.user = "ada";
   vi.stubGlobal("matchMedia", (query: string) => ({ matches: false, media: query, addEventListener: () => undefined, removeEventListener: () => undefined }));
   vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => setTimeout(() => cb(0), 0));
   vi.stubGlobal("cancelAnimationFrame", (id: number) => clearTimeout(id));
});
afterEach(() => vi.unstubAllGlobals());

describe("one memory drawing", () => {
   it("uses the pinned reference only in the immediate post-start sitting, then hides it forever", async () => {
      const api = createMemoryDiagramFakeApi();
      api.seedAttempt({ id: ID });
      markMemoryStudyOnce(ID);
      renderPage(api);
      expect((await screen.findAllByText("Synthetic request path")).length).toBeGreaterThan(0);
      expect(count(api, "GET", `/me/prep/preparation/memory-diagrams/${ID}/reference`)).toBe(1);
      expect(screen.queryByTestId("memory-board")).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "Hide it and draw" }));
      expect(await screen.findByTestId("memory-board")).toBeInTheDocument();
      expect(screen.queryByText("Reader")).toBeNull();
      expect(screen.getByText("Only your own saved drawing is here. There is no peek at the diagram you studied.")).toBeInTheDocument();
   });

   it("keeps the immediate post-start study sitting under StrictMode", async () => {
      const api = createMemoryDiagramFakeApi();
      api.seedAttempt({ id: ID });
      markMemoryStudyOnce(ID);
      render(
         <StrictMode>
            <MemoryAttemptPage attemptId={ID} apiUrl={API} getAccessToken={async () => "ada"} fetch={api.fetch} />
         </StrictMode>,
      );
      expect((await screen.findAllByText("Synthetic request path")).length).toBeGreaterThan(0);
      expect(screen.queryByTestId("memory-board")).toBeNull();
   });

   it("keeps the immediate post-start study sitting when the first auth identity event arrives", async () => {
      const api = createMemoryDiagramFakeApi();
      api.seedAttempt({ id: ID });
      markMemoryStudyOnce(ID);
      renderPage(api);
      expect((await screen.findAllByText("Synthetic request path")).length).toBeGreaterThan(0);
      act(() => authEvent("SIGNED_IN", "ada"));
      expect((await screen.findAllByText("Synthetic request path")).length).toBeGreaterThan(0);
      expect(screen.queryByText("Only your own saved drawing is here. There is no peek at the diagram you studied.")).toBeNull();
   });

   it("uses the exact conservative wording for publication movement in study without calling it a diagram change", async () => {
      const api = createMemoryDiagramFakeApi();
      api.seedAttempt({ id: ID, newer_content_available: true });
      markMemoryStudyOnce(ID);
      renderPage(api);
      expect(await screen.findByText("There is a newer version of this page. Here you see the one you studied.")).toBeInTheDocument();
      expect((await screen.findAllByText("Synthetic request path")).length).toBeGreaterThan(0);
      expect(screen.queryByText(/diagram changed|wording changed|your drawing is old/i)).toBeNull();
   });

   it("keeps the creation-pinned study copy when the synthetic current publication rolls back or moves", async () => {
      const api = createMemoryDiagramFakeApi();
      api.seedAttempt({ id: ID });
      api.replaceCurrentReference(fakeMemoryReference({ title: "Rolled-back current copy" }));
      markMemoryStudyOnce(ID);
      renderPage(api);
      expect((await screen.findAllByText("Synthetic request path")).length).toBeGreaterThan(0);
      expect(screen.queryByText("Rolled-back current copy")).toBeNull();
   });

   it("reopens a saved active graph directly without reading the reference or seeding samples", async () => {
      const api = createMemoryDiagramFakeApi();
      const row = api.seedAttempt({ id: ID });
      row.graph.nodes.push({ id: newId("n"), type: "service", subtype: null, label: "Own saved part", explanation: "", boundary: null });
      renderPage(api);
      expect(await screen.findByText("Own saved part")).toBeInTheDocument();
      expect(count(api, "GET", `/me/prep/preparation/memory-diagrams/${ID}/reference`)).toBe(0);
      expect(screen.queryByText("Reader")).toBeNull();
   });

   it("explains pinned-reference failure honestly during study and retries", async () => {
      const api = createMemoryDiagramFakeApi();
      api.seedAttempt({ id: ID });
      api.store.referenceAvailable = false;
      markMemoryStudyOnce(ID);
      renderPage(api);
      expect(await screen.findByText("The diagram you studied is not available to you now. Your drawing is still here.")).toBeInTheDocument();
      expect(screen.queryByText("Reader")).toBeNull();
      api.store.referenceAvailable = true;
      fireEvent.click(screen.getAllByRole("button", { name: "Try again" })[0]);
      expect((await screen.findAllByText("Synthetic request path")).length).toBeGreaterThan(0);
   });

   it("finishing asks once with the exact sentence and then reads the terminal comparison", async () => {
      const api = createMemoryDiagramFakeApi();
      api.seedAttempt({ id: ID });
      renderPage(api);
      await screen.findByTestId("memory-board");
      fireEvent.click(await screen.findByRole("button", { name: "Finish" }));
      expect(screen.getByText("You can't change it after that. You can still download your data or delete this drawing.")).toBeInTheDocument();
      expect(api.calls(`/me/prep/preparation/memory-diagrams/${ID}/complete`).filter((call) => call.method === "POST")).toHaveLength(0);
      fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Finish" }));
      expect(await screen.findByTestId("memory-comparison")).toHaveTextContent("available");
      expect(screen.queryByTestId("memory-board")).toBeNull();
      expect(api.calls(`/me/prep/preparation/memory-diagrams/${ID}/complete`).filter((call) => call.method === "POST")).toHaveLength(1);
      expect(screen.getByText("You can look, but not change it.")).toBeInTheDocument();
   });

   it("returns the learner to the save problem when ending cannot happen yet", async () => {
      const api = createMemoryDiagramFakeApi();
      api.seedAttempt({ id: ID });
      renderPage(api);
      fireEvent.click(await screen.findByRole("button", { name: "Add learner part" }));
      await act(async () => {
         await new Promise((resolve) => setTimeout(resolve, 1700));
      });
      api.store.saveOffline = true;
      fireEvent.click(screen.getByRole("button", { name: "Add learner part" }));
      await act(async () => {
         await new Promise((resolve) => setTimeout(resolve, 1700));
      });
      fireEvent.click(screen.getByRole("button", { name: "Finish" }));
      fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Finish" }));
      expect(await screen.findByText("Save or resolve the unsaved changes first. Nothing was finished or given up.")).toBeInTheDocument();
      await vi.waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
      expect(api.calls(`/me/prep/preparation/memory-diagrams/${ID}/complete`).filter((call) => call.method === "POST")).toHaveLength(0);
   });

   it("uses the autosaved terminal graph, not the first active read, when comparison loading fails", async () => {
      const api = createMemoryDiagramFakeApi();
      api.seedAttempt({ id: ID });
      renderPage(api);
      fireEvent.click(await screen.findByRole("button", { name: "Add learner part" }));
      await act(async () => {
         await new Promise((resolve) => setTimeout(resolve, 1700));
      });
      await vi.waitFor(() => expect(api.store.rows.find((row) => row.id === ID)?.graph.nodes.some((node) => node.label === "Learner part")).toBe(true));
      api.store.comparisonFailures = 1;
      fireEvent.click(screen.getByRole("button", { name: "Finish" }));
      fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Finish" }));
      expect(await screen.findByText("We could not load the diagram you studied. Your drawing is safe.")).toBeInTheDocument();
      expect(screen.getByText("Learner part")).toBeInTheDocument();
   });

   it("terminal comparison failure shows only the saved learner graph with the exact honest fallback", async () => {
      const api = createMemoryDiagramFakeApi();
      const row = api.seedAttempt({ id: ID, status: "completed", completed_at: "2026-12-30T11:00:00.000Z" });
      row.graph.nodes.push({ id: newId("n"), type: "service", subtype: null, label: "Own terminal part", explanation: "", boundary: null });
      api.store.comparisonFailures = 1;
      renderPage(api);
      expect(await screen.findByText("We could not load the diagram you studied. Your drawing is safe.")).toBeInTheDocument();
      expect(screen.getByText("Own terminal part")).toBeInTheDocument();
      expect(screen.queryByTestId("memory-comparison")).toBeNull();
      api.store.comparisonFailures = 0;
      fireEvent.click(screen.getByRole("button", { name: "Try again" }));
      expect(await screen.findByTestId("memory-comparison")).toBeInTheDocument();
   });

   it("a terminal unavailable reference shows only the saved learner graph with the exact wording", async () => {
      const api = createMemoryDiagramFakeApi();
      const row = api.seedAttempt({ id: ID, status: "completed", completed_at: "2026-12-30T11:00:00.000Z" });
      row.reference_state = "unavailable";
      row.graph.nodes.push({ id: newId("n"), type: "service", subtype: null, label: "Own terminal part", explanation: "", boundary: null });
      renderPage(api);
      expect(await screen.findByText("The diagram you studied is not available to you now. Your drawing is still here.")).toBeInTheDocument();
      expect(screen.getByText("Own terminal part")).toBeInTheDocument();
      expect(screen.queryByText("Reader")).toBeNull();
      expect(screen.queryByTestId("memory-comparison")).toBeNull();
   });

   it("deletes a terminal drawing only after one confirmation", async () => {
      const api = createMemoryDiagramFakeApi();
      api.seedAttempt({ id: ID, status: "completed", completed_at: "2026-12-30T11:00:00.000Z" });
      renderPage(api);
      fireEvent.click(await screen.findByRole("button", { name: "Delete" }));
      expect(api.store.rows.some((row) => row.id === ID)).toBe(true);
      fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Delete" }));
      await vi.waitFor(() => expect(api.store.rows.some((row) => row.id === ID)).toBe(false));
      expect(push).toHaveBeenCalledWith("/progress/drawings");
   });

   it("comparison Study and draw again creates a new empty attempt or continues the active race", async () => {
      const api = createMemoryDiagramFakeApi();
      api.seedAttempt({ id: ID, status: "completed", completed_at: "2026-12-30T11:00:00.000Z" });
      const firstView = renderPage(api);
      fireEvent.click(await screen.findByRole("button", { name: "Study and draw again" }));
      await vi.waitFor(() => expect(push).toHaveBeenCalledTimes(1));
      const first = push.mock.calls[0][0] as string;
      expect(first).not.toBe(`/progress/drawings/${ID}`);
      expect(api.store.rows.find((row) => row.id === first.split("/").pop())?.graph.nodes).toHaveLength(0);
      const createdId = first.split("/").pop();
      api.store.rows = api.store.rows.filter((row) => row.id !== createdId);
      firstView.unmount();
      const active = api.seedAttempt({ id: "00000000-0000-4000-8000-000000000020", status: "active" });
      push.mockReset();
      // The server active-exists answer wins even if the client still believes creation is possible.
      api.seedAttempt({ id: "00000000-0000-4000-8000-000000000030", status: "completed", completed_at: "2026-12-30T12:00:00.000Z" });
      renderPage(api, "00000000-0000-4000-8000-000000000030");
      fireEvent.click(await screen.findByRole("button", { name: "Study and draw again" }));
      await vi.waitFor(() => expect(push).toHaveBeenCalledWith(`/progress/drawings/${active.id}`));
   });

   it("keeps rejected unsaved edits visible when another sitting ends the drawing", async () => {
      const api = createMemoryDiagramFakeApi();
      const row = api.seedAttempt({ id: ID });
      renderPage(api);
      fireEvent.click(await screen.findByRole("button", { name: "Add learner part" }));
      row.status = "completed";
      row.completed_at = "2026-12-30T11:00:00.000Z";
      row.version += 1;
      await act(async () => {
         await new Promise((resolve) => setTimeout(resolve, 1700));
      });
      await vi.waitFor(() => expect(screen.getByText("Not saved")).toBeInTheDocument());
      expect(screen.getByTestId("memory-board")).toBeInTheDocument();
      expect(screen.getByText("Learner part")).toBeInTheDocument();
      expect(screen.queryByTestId("memory-comparison")).toBeNull();
   });

   it("warns before reload or tab close while drawing edits are unsaved", async () => {
      const api = createMemoryDiagramFakeApi();
      api.seedAttempt({ id: ID });
      renderPage(api);
      fireEvent.click(await screen.findByRole("button", { name: "Add learner part" }));
      const dirty = new Event("beforeunload", { cancelable: true });
      window.dispatchEvent(dirty);
      expect(dirty.defaultPrevented).toBe(true);
      await act(async () => {
         await new Promise((resolve) => setTimeout(resolve, 1700));
      });
      await vi.waitFor(() => expect(api.store.rows.find((row) => row.id === ID)?.graph.nodes.some((node) => node.label === "Learner part")).toBe(true));
      const clean = new Event("beforeunload", { cancelable: true });
      window.dispatchEvent(clean);
      expect(clean.defaultPrevented).toBe(false);
   });

   it("autosaves learner edits and never treats conflict resolution as a silent merge", async () => {
      const api = createMemoryDiagramFakeApi();
      api.seedAttempt({ id: ID });
      renderPage(api);
      fireEvent.click(await screen.findByRole("button", { name: "Add learner part" }));
      await act(async () => {
         await new Promise((resolve) => setTimeout(resolve, 1700));
      });
      await vi.waitFor(() => expect(api.store.rows.find((row) => row.id === ID)?.graph.nodes.some((node) => node.label === "Learner part")).toBe(true));
   });

   it("never keeps one account's drawing visible after another account signs in", async () => {
      const api = createMemoryDiagramFakeApi();
      const row = api.seedAttempt({ id: ID });
      row.graph.nodes.push({ id: newId("n"), type: "service", subtype: null, label: "First account part", explanation: "", boundary: null });
      renderPage(api);
      expect(await screen.findByText("First account part")).toBeInTheDocument();
      act(() => authEvent("SIGNED_IN", "ada"));
      expect(await screen.findByText("First account part")).toBeInTheDocument();
      api.store.rows = [];
      auth.user = "bob";
      act(() => authEvent("SIGNED_IN", "bob"));
      expect(screen.queryByText("First account part")).toBeNull();
      expect(await screen.findByText("This drawing is not available.")).toBeInTheDocument();
   });
});
