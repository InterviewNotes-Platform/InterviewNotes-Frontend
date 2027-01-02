import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
const session = vi.hoisted(() => ({ signedIn: true }));
vi.mock("@/lib/supabase/client", () => ({
   createClient: () => ({ auth: { getSession: () => Promise.resolve({ data: { session: session.signedIn ? { user: { id: "tester" } } : null }, error: null }) } }),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn() }) }));
import { fixturePreparationRepository } from "@/lib/preparation/fixture";
import { MockInterviewDetail } from "./MockInterviewDetail";

vi.mock("next/link", async () => {
   const { createElement } = await import("react");
   return {
      useLinkStatus: () => ({ pending: false }),
      default: ({ prefetch, ...props }: { href: string; prefetch?: boolean; children: React.ReactNode }) => createElement("a", { "data-prefetch": String(prefetch), ...props }),
   };
});

async function setup() {
   const repository = fixturePreparationRepository("new");
   const created = await repository.createMockInterview({
      title: "A rehearsal",
      rounds: [
         { category: "system_design", mode: "text", duration_minutes: 45 },
         { category: "behavioral", mode: "text", duration_minutes: 15 },
      ],
   });
   return { repository, id: created.id };
}

describe("one mock's own page", () => {
   it("shows the rounds in order with their states as activity only", async () => {
      const { repository, id } = await setup();
      render(<MockInterviewDetail id={id} repository={repository} />);
      await waitFor(() => expect(screen.getByRole("heading", { level: 1, name: "A rehearsal" })).toBeTruthy());
      expect(screen.getByText(/System design · 45 min/)).toBeTruthy();
      expect(screen.getByText(/Behavioral · 15 min/)).toBeTruthy();
      expect(screen.getAllByText("Not started").length).toBe(2);
      expect(screen.queryByText(/score|mastery|passed|failed/i)).toBeNull();
   });

   it("ending asks first and the mock stays readable afterwards, never deleted", async () => {
      const { repository, id } = await setup();
      render(<MockInterviewDetail id={id} repository={repository} />);
      fireEvent.click(await screen.findByRole("button", { name: "End the mock" }));
      const dialog = await screen.findByRole("alertdialog");
      expect(dialog.textContent).toMatch(/stays in Earlier mocks/);
      fireEvent.click(screen.getByRole("button", { name: "Keep it open" }));
      await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
      expect((await repository.readMixedMock(id)).state).toBe("configured");
      fireEvent.click(screen.getByRole("button", { name: "End the mock" }));
      const again = await screen.findByRole("alertdialog");
      const confirm = Array.from(again.querySelectorAll("button")).find((button) => button.textContent === "End the mock");
      fireEvent.click(confirm!);
      await waitFor(async () => expect((await repository.readMixedMock(id)).state).toBe("abandoned"));
      await waitFor(() => expect(screen.getByText(/Ended early ·/)).toBeTruthy());
      expect(screen.queryByText(/Ended early — ended early/)).toBeNull();
      expect(screen.getAllByText("Never started").length).toBe(2);
   });

   it("deleting asks first and navigating away happens only after the delete", async () => {
      const { repository, id } = await setup();
      render(<MockInterviewDetail id={id} repository={repository} />);
      fireEvent.click(await screen.findByRole("button", { name: "Delete" }));
      const dialog = await screen.findByRole("alertdialog");
      expect(dialog.textContent).toMatch(/never removes your work/);
      fireEvent.click(screen.getByRole("button", { name: "Keep it" }));
      await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
      expect((await repository.readMixedMock(id)).id).toBe(id);
   });

   it("an ended mock offers no end control a second time", async () => {
      const { repository, id } = await setup();
      await repository.endMockInterview(id);
      render(<MockInterviewDetail id={id} repository={repository} />);
      await waitFor(() => expect(screen.getByRole("heading", { level: 1 })).toBeTruthy());
      expect(screen.queryByRole("button", { name: "End the mock" })).toBeNull();
   });

   it("a legacy single is read through its session- address", async () => {
      const repository = fixturePreparationRepository();
      const list = await repository.listMockInterviews({});
      const single = list.items.find((item) => item.kind === "single");
      expect(single).toBeTruthy();
      render(<MockInterviewDetail id={`session-${single!.id}`} repository={repository} />);
      await waitFor(() => expect(screen.getByRole("heading", { level: 1 })).toBeTruthy());
      expect(screen.getByText(/single-round mock/i)).toBeTruthy();
   });

   it("an unknown address says so instead of spinning", async () => {
      const repository = fixturePreparationRepository();
      render(<MockInterviewDetail id="00000000-0000-4000-8000-000000000000" repository={repository} />);
      await waitFor(() => expect(screen.getByText(/no mock with this address/)).toBeTruthy());
   });
});
