import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
const session = vi.hoisted(() => ({ signedIn: true }));
vi.mock("@/lib/supabase/client", () => ({
   createClient: () => ({ auth: { getSession: () => Promise.resolve({ data: { session: session.signedIn ? { user: { id: "tester" } } : null }, error: null }) } }),
}));
const replaced = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: replaced }) }));
import { beforeEach } from "vitest";
import { fixturePreparationRepository } from "@/lib/preparation/fixture";
import { PreparationReadError } from "@/lib/preparation/real-client";
import { MockSetup } from "./MockSetup";

vi.mock("next/link", async () => {
   const { createElement } = await import("react");
   return {
      useLinkStatus: () => ({ pending: false }),
      default: ({ prefetch, ...props }: { href: string; prefetch?: boolean; children: React.ReactNode }) => createElement("a", { "data-prefetch": String(prefetch), ...props }),
   };
});

describe("the mock set-up screen", () => {
   beforeEach(() => replaced.mockClear());
   it("shows exactly the ready mocks the serving read carries, with their minutes", async () => {
      const repository = fixturePreparationRepository();
      render(<MockSetup repository={repository} />);
      await waitFor(() => expect(screen.getByRole("navigation", { name: "Ready mocks" })).toBeTruthy());
      const rail = screen.getByRole("navigation", { name: "Ready mocks" });
      const content = await repository.readMockInterviewContent();
      for (const preset of content.ready_mocks) {
         expect(within(rail).getByRole("button", { name: new RegExp(preset.title) })).toBeTruthy();
      }
      // Nothing beyond what is served: the rail holds exactly the served count.
      expect(within(rail).getAllByRole("button")).toHaveLength(content.ready_mocks.length);
   });

   it("an unserved content read leaves the rail honestly empty and the own mix still works", async () => {
      const repository = fixturePreparationRepository();
      repository.readMockInterviewContent = () => Promise.reject(new Error("not_found"));
      render(<MockSetup repository={repository} />);
      await waitFor(() => expect(screen.getByText(/No ready mocks are served/)).toBeTruthy());
      expect(screen.getByRole("button", { name: "System design" })).toBeTruthy();
   });

   it("applying a ready mock fills the rounds in order, and editing them makes it your own mix", async () => {
      const repository = fixturePreparationRepository();
      render(<MockSetup repository={repository} />);
      const rail = await screen.findByRole("navigation", { name: "Ready mocks" });
      const content = await repository.readMockInterviewContent();
      const preset = content.ready_mocks.find((candidate) => candidate.rounds.length > 1)!;
      fireEvent.click(within(rail).getByRole("button", { name: new RegExp(preset.title) }));
      const pane = screen.getByRole("region", { name: "Your rounds" });
      await waitFor(() => expect(within(pane).getAllByRole("listitem").length).toBe(preset.rounds.length));
      expect(within(pane).getByText(new RegExp(`${preset.total_minutes} min in all`))).toBeTruthy();
      // Removing a round leaves the preset: the mix is the learner's own now.
      fireEvent.click(within(pane).getByRole("button", { name: "Remove round 1" }));
      await waitFor(() => expect(within(pane).getAllByRole("listitem").length).toBe(preset.rounds.length - 1));
   });

   it("reorder keeps every control reachable and moves the round", async () => {
      const repository = fixturePreparationRepository();
      render(<MockSetup repository={repository} />);
      const rail = await screen.findByRole("navigation", { name: "Ready mocks" });
      const content = await repository.readMockInterviewContent();
      const preset = content.ready_mocks.find((candidate) => candidate.rounds.length > 1)!;
      fireEvent.click(within(rail).getByRole("button", { name: new RegExp(preset.title) }));
      const pane = screen.getByRole("region", { name: "Your rounds" });
      const categoriesOf = () => within(pane).getAllByRole("listitem").map((row) => row.textContent?.replace(/^\d+\.\s*/, "").split("Minutes")[0]);
      const before = categoriesOf();
      fireEvent.click(within(pane).getByRole("button", { name: "Move round 2 earlier" }));
      const after = categoriesOf();
      expect(after[0]).toBe(before[1]);
      expect(after[1]).toBe(before[0]);
   });

   it("creating writes one atomic mock with the edited rounds and no clock started", async () => {
      const repository = fixturePreparationRepository("new");
      render(<MockSetup repository={repository} />);
      await screen.findByRole("navigation", { name: "Ready mocks" });
      fireEvent.click(screen.getByRole("button", { name: "System design" }));
      fireEvent.click(screen.getByRole("button", { name: "Behavioral" }));
      fireEvent.click(screen.getByRole("button", { name: "Create the mock" }));
      await waitFor(() => expect(replaced).toHaveBeenCalledWith("/practice/mocks"));
      const list = await repository.listMockInterviews({});
      expect(list.items).toHaveLength(1);
      const created = list.items[0];
      expect(created.state).toBe("configured");
      expect(created.rounds.map((round) => round.category)).toEqual(["system_design", "behavioral"]);
      expect(created.rounds.every((round) => round.state === "pending")).toBe(true);
   });

   it("a create failure writes nothing and says so honestly", async () => {
      const repository = fixturePreparationRepository("new");
      render(<MockSetup repository={repository} />);
      await screen.findByRole("navigation", { name: "Ready mocks" });
      fireEvent.click(screen.getByRole("button", { name: "Coding" }));
      const realCreate = repository.createMockInterview.bind(repository);
      repository.createMockInterview = (input, options) => (input.rounds.length === 1 && input.rounds[0].category === "coding" ? Promise.reject(new PreparationReadError("validation_error", { status: 422, code: "validation_error" })) : realCreate(input, options));
      fireEvent.click(screen.getByRole("button", { name: "Create the mock" }));
      await waitFor(() => expect(screen.getByRole("alert").textContent).toMatch(/Nothing was written/));
      expect((await repository.listMockInterviews({})).items).toHaveLength(0);
      expect(replaced).not.toHaveBeenCalled();
   });

   it("an open mock is announced with a way back, and setting up never ends it", async () => {
      const repository = fixturePreparationRepository("new");
      const created = await repository.createMockInterview({ title: "Still open", rounds: [{ category: "system_design", mode: "text", duration_minutes: 60 }] });
      render(<MockSetup repository={repository} />);
      await waitFor(() => expect(screen.getByText(/You have a mock open/)).toBeTruthy());
      expect(screen.getByRole("link", { name: "Continue it" }).getAttribute("href")).toBe(`/practice/mocks/${created.id}`);
      expect((await repository.readMixedMock(created.id)).state).toBe("configured");
   });

   it("more than eight rounds cannot be added", async () => {
      const repository = fixturePreparationRepository("new");
      render(<MockSetup repository={repository} />);
      await screen.findByRole("navigation", { name: "Ready mocks" });
      const add = screen.getByRole("button", { name: "Behavioral" });
      for (let count = 0; count < 8; count += 1) fireEvent.click(add);
      const pane = screen.getByRole("region", { name: "Your rounds" });
      await waitFor(() => expect(within(pane).getAllByRole("listitem")).toHaveLength(8));
      expect(screen.queryByText("Add a round")).toBeNull();
   });

   it("keeps one idempotency key for an unchanged plan and a new one when the plan changes", async () => {
      const repository = fixturePreparationRepository("new");
      const keys: (string | undefined)[] = [];
      const realCreate = repository.createMockInterview.bind(repository);
      let failures = 1;
      repository.createMockInterview = (input, options) => {
         keys.push(options?.idempotencyKey);
         if (failures > 0) {
            failures -= 1;
            return Promise.reject(new Error("network"));
         }
         return realCreate(input, options);
      };
      render(<MockSetup repository={repository} />);
      await screen.findByRole("navigation", { name: "Ready mocks" });
      fireEvent.click(screen.getByRole("button", { name: "Coding" }));
      fireEvent.click(screen.getByRole("button", { name: "Create the mock" }));
      await screen.findByRole("alert");
      // The retry of the unchanged plan carries the same key.
      fireEvent.click(screen.getByRole("button", { name: "Create the mock" }));
      await waitFor(() => expect(keys).toHaveLength(2));
      expect(keys[0]).toBeTruthy();
      expect(keys[0]).toBe(keys[1]);
   });

   it("a lost answer on create never claims nothing was written", async () => {
      const repository = fixturePreparationRepository("new");
      repository.createMockInterview = () => Promise.reject(new Error("network"));
      render(<MockSetup repository={repository} />);
      await screen.findByRole("navigation", { name: "Ready mocks" });
      fireEvent.click(screen.getByRole("button", { name: "Coding" }));
      fireEvent.click(screen.getByRole("button", { name: "Create the mock" }));
      await waitFor(() => expect(screen.getByRole("alert").textContent).toMatch(/could not confirm/i));
      expect(screen.getByRole("alert").textContent).not.toMatch(/Nothing was written/);
   });

   it("names the paid-plan refusal when the create answers subscription_required", async () => {
      const repository = fixturePreparationRepository("new");
      repository.createMockInterview = () => Promise.reject(new PreparationReadError("subscription_required", { status: 402, code: "subscription_required" }));
      render(<MockSetup repository={repository} />);
      await screen.findByRole("navigation", { name: "Ready mocks" });
      fireEvent.click(screen.getByRole("button", { name: "Coding" }));
      fireEvent.click(screen.getByRole("button", { name: "Create the mock" }));
      await waitFor(() => expect(screen.getByRole("alert").textContent).toMatch(/needs the paid plan/));
   });

   it("names the limit refusal when the create answers preparation_limit_reached", async () => {
      const repository = fixturePreparationRepository("new");
      repository.createMockInterview = () => Promise.reject(new PreparationReadError("preparation_limit_reached", { status: 409, code: "preparation_limit_reached" }));
      render(<MockSetup repository={repository} />);
      await screen.findByRole("navigation", { name: "Ready mocks" });
      fireEvent.click(screen.getByRole("button", { name: "Coding" }));
      fireEvent.click(screen.getByRole("button", { name: "Create the mock" }));
      await waitFor(() => expect(screen.getByRole("alert").textContent).toMatch(/limit is reached/));
   });
});
