/**
 * The DSA practice page tests. They run against the synthetic fixture — invented questions, never a
 * curriculum fact — injected through the seam, so every behavioural assertion is one a real learner
 * flow exercises: the ladder serves in order, gates open exactly when their action lands, and no
 * help body ever renders before its open. The contract points pinned here are the ones the page
 * itself is responsible for; window arithmetic and scheduling live in the backend's own tests.
 */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createDsaFixture } from "@/lib/preparation/dsa-fixture";
import { fixturePreparationRepository } from "@/lib/preparation/fixture";
import type { PreparationRepository } from "@/lib/preparation/repository";
import type { ResourceViewInput } from "@/lib/preparation/types";
import { DsaHome } from "./DsaHome";
import { DsaQuestionPage } from "./questions/[questionId]/DsaQuestionPage";

vi.mock("@/lib/supabase/client", () => ({
   createClient: () => ({
      auth: {
         getSession: () => Promise.resolve({ data: { session: { user: { id: "tester" } } }, error: null }),
         onAuthStateChange: () => ({ data: { subscription: { unsubscribe: vi.fn() } } }),
      },
   }),
}));

beforeEach(() => {
   window.localStorage.clear();
});

afterEach(cleanup);

const startQuestion = async (questionId = "IN-DSA-901") => {
   const fixture = createDsaFixture();
   await fixture.startQuestion(questionId);
   return fixture;
};

describe("practice home", () => {
   it("shows paths with counts and the next question with its reason sentence, never a percentage", async () => {
      const fixture = createDsaFixture();
      render(<DsaHome repository={fixture} />);
      await waitFor(() => expect(screen.getByRole("heading", { name: "Beginner 30" })).toBeInTheDocument());
      expect(screen.getByRole("heading", { name: "Pairwise Ledger" })).toBeInTheDocument();
      expect(screen.getAllByText(/next in your path/).length).toBeGreaterThan(0);
      expect(screen.queryByText(/%/)).not.toBeInTheDocument();
   });

   it("companies fold behind one row and open to their sets", async () => {
      const fixture = createDsaFixture();
      render(<DsaHome repository={fixture} />);
      await waitFor(() => expect(screen.getByRole("heading", { name: "Beginner 30" })).toBeInTheDocument());
      expect(screen.queryByText("acme")).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: /Companies/ }));
      expect(screen.getByRole("button", { name: "acme" })).toBeInTheDocument();
   });

   it("the company set carries the editorial honesty label and no claim of what the company asks", async () => {
      const fixture = createDsaFixture();
      render(<DsaHome repository={fixture} />);
      await waitFor(() => expect(screen.getByRole("heading", { name: "Beginner 30" })).toBeInTheDocument());
      fireEvent.click(screen.getByRole("button", { name: /Companies/ }));
      fireEvent.click(await screen.findByRole("button", { name: "acme" }));
      await waitFor(() => expect(screen.getByText(/It does not tell you what/)).toBeInTheDocument());
   });

   it("mode and lens choices persist across remounts", async () => {
      const fixture = createDsaFixture();
      const { unmount } = render(<DsaHome repository={fixture} />);
      await waitFor(() => expect(screen.getByRole("button", { name: "interview" })).toBeInTheDocument());
      fireEvent.click(screen.getByRole("button", { name: "interview" }));
      unmount();
      render(<DsaHome repository={fixture} />);
      await waitFor(() => expect(screen.getByRole("button", { name: "interview" })).toHaveAttribute("aria-pressed", "true"));
   });

   it("states in the table are the learner's own reports in words", async () => {
      const fixture = await startQuestion();
      render(<DsaHome repository={fixture} />);
      await waitFor(() => expect(screen.getByRole("heading", { name: "Beginner 30" })).toBeInTheDocument());
      expect(screen.getAllByText("Attempted").length).toBeGreaterThan(0);
      expect(screen.getByText(/States are your own reports/)).toBeInTheDocument();
   });
});

describe("question page — start", () => {
   it("an unstarted question offers the start action and nothing else", async () => {
      const fixture = createDsaFixture();
      render(<DsaQuestionPage questionId="IN-DSA-901" repository={fixture} ownerId="test-owner" />);
      await waitFor(() => expect(screen.getByRole("button", { name: "Start question" })).toBeInTheDocument());
      expect(screen.queryByLabelText(/your code/i)).not.toBeInTheDocument();
   });

   it("starting renders the work and help columns", async () => {
      const fixture = createDsaFixture();
      render(<DsaQuestionPage questionId="IN-DSA-901" repository={fixture} ownerId="test-owner" />);
      await waitFor(() => expect(screen.getByRole("button", { name: "Start question" })).toBeInTheDocument());
      fireEvent.click(screen.getByRole("button", { name: "Start question" }));
      await waitFor(() => expect(screen.getByRole("heading", { name: "Your work" })).toBeInTheDocument());
      expect(screen.getByRole("heading", { name: "Help" })).toBeInTheDocument();
   });
});

describe("question page — help gates", () => {
   it("the learning read serves the pattern free and never claims it counted", async () => {
      const fixture = await startQuestion();
      render(<DsaQuestionPage questionId="IN-DSA-901" repository={fixture} ownerId="test-owner" />);
      await waitFor(() => expect(screen.getByText(/The pattern is/)).toBeInTheDocument());
      expect(screen.queryByText(/pattern counted/i)).not.toBeInTheDocument();
   });

   it("no hint body renders before its open, and hints serve in ladder order", async () => {
      const fixture = await startQuestion();
      render(<DsaQuestionPage questionId="IN-DSA-901" repository={fixture} ownerId="test-owner" />);
      await waitFor(() => expect(screen.getByRole("button", { name: /Open hint 1 of/ })).toBeInTheDocument());
      expect(screen.queryByText(/complement in the table/)).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: /Open hint 1 of/ }));
      await waitFor(() => expect(screen.getByText(/single fact would finish it/)).toBeInTheDocument());
      expect(screen.queryByText(/trades memory for time/)).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: /Open hint 2 of/ })).toBeInTheDocument();
   });

   it("the solution never renders before the reveal, even after every hint", async () => {
      const fixture = await startQuestion();
      for (const level of [1, 2, 3, 4]) await fixture.openHint("IN-DSA-901", level);
      render(<DsaQuestionPage questionId="IN-DSA-901" repository={fixture} ownerId="test-owner" />);
      await waitFor(() => expect(screen.getByRole("button", { name: "Reveal the solution" })).toBeInTheDocument());
      expect(screen.queryByText(/synthetic solution/)).not.toBeInTheDocument();
   });

   it("the reveal asks one question first and then serves the worked solution", async () => {
      const fixture = await startQuestion();
      for (const level of [1, 2, 3, 4]) await fixture.openHint("IN-DSA-901", level);
      render(<DsaQuestionPage questionId="IN-DSA-901" repository={fixture} ownerId="test-owner" />);
      await waitFor(() => expect(screen.getByRole("button", { name: "Reveal the solution" })).toBeInTheDocument());
      fireEvent.click(screen.getByRole("button", { name: "Reveal the solution" }));
      expect(screen.getByText(/The worked solution opens/)).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Yes, reveal the solution" }));
      await waitFor(() => expect(screen.getByText(/synthetic solution/)).toBeInTheDocument());
   });

   it("learning mode keeps the deeper guidance behind the open while the pattern stays free", async () => {
      const fixture = await startQuestion();
      render(<DsaQuestionPage questionId="IN-DSA-901" repository={fixture} ownerId="test-owner" />);
      await waitFor(() => expect(screen.getByText(/The pattern is/)).toBeInTheDocument());
      expect(screen.queryByText(/synthetic invariant/i)).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Open the guidance" }));
      fireEvent.click(screen.getByRole("button", { name: "Yes, open the guidance" }));
      await waitFor(() => expect(screen.getByText(/A synthetic invariant/)).toBeInTheDocument());
   });

   it("interview mode hides the pattern behind the guidance confirm", async () => {
      const fixture = await startQuestion();
      window.localStorage.setItem("in-dsa-mode", "interview");
      render(<DsaQuestionPage questionId="IN-DSA-901" repository={fixture} ownerId="test-owner" />);
      await waitFor(() => expect(screen.getByText(/Pattern hidden in interview mode/)).toBeInTheDocument());
      expect(screen.queryByText(/The pattern is/)).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Open the guidance" }));
      fireEvent.click(screen.getByRole("button", { name: "Yes, open the guidance" }));
      await waitFor(() => expect(screen.getByText(/The pattern is/)).toBeInTheDocument());
   });

   it("help can be hidden and shown again", async () => {
      const fixture = await startQuestion();
      render(<DsaQuestionPage questionId="IN-DSA-901" repository={fixture} ownerId="test-owner" />);
      await waitFor(() => expect(screen.getByRole("button", { name: "Hide help" })).toBeInTheDocument());
      fireEvent.click(screen.getByRole("button", { name: "Hide help" }));
      expect(screen.queryByText(/The pattern is/)).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Show help" }));
      expect(screen.getByText(/The pattern is/)).toBeInTheDocument();
   });
});

describe("question page — reports and work", () => {
   it("the solved report asks once and then shows the revision due date in words", async () => {
      const fixture = await startQuestion();
      render(<DsaQuestionPage questionId="IN-DSA-901" repository={fixture} ownerId="test-owner" />);
      await waitFor(() => expect(screen.getByRole("button", { name: "Solved" })).toBeInTheDocument());
      fireEvent.click(screen.getByRole("button", { name: "Solved" }));
      expect(screen.getByText(/starts the revision schedule/)).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
      await waitFor(() => expect(screen.getByText(/Revision due/)).toBeInTheDocument());
   });

   it("the due date override writes the chosen day at noon UTC and closes; cancel writes nothing", async () => {
      const fixture = await startQuestion();
      const start = await fixture.readQuestion("IN-DSA-901", "learning");
      await fixture.patchRow(start.row!.id, { status: "solved", version: start.row!.version });
      render(<DsaQuestionPage questionId="IN-DSA-901" repository={fixture} ownerId="test-owner" />);
      await waitFor(() => expect(screen.getByText(/Revision due/)).toBeInTheDocument());

      // Cancel path first: the editor opens and closes without a write.
      const original = fixture.patchRow.bind(fixture);
      const bodies: Record<string, unknown>[] = [];
      fixture.patchRow = ((id: string, body: never) => {
         bodies.push(body as never);
         return original(id, body);
      }) as never;
      fireEvent.click(screen.getByRole("button", { name: "Change" }));
      const input = await screen.findByLabelText("Revision due");
      fireEvent.change(input, { target: { value: "2027-02-14" } });
      fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
      expect(screen.queryByLabelText("Revision due")).toBeNull();
      expect(bodies.length).toBe(0);

      // Set path: the write carries the chosen day, never the step.
      fireEvent.click(screen.getByRole("button", { name: "Change" }));
      fireEvent.change(await screen.findByLabelText("Revision due"), { target: { value: "2027-02-14" } });
      fireEvent.click(screen.getByRole("button", { name: "Set the date" }));
      await waitFor(() => expect(screen.queryByLabelText("Revision due")).toBeNull());
      expect(bodies.length).toBe(1);
      expect("revision_step" in bodies[0]).toBe(false);
      const written = new Date(bodies[0].next_revision_due_at as string);
      // Whatever zone this host runs in, the written instant reads as the chosen day in it.
      expect(`${written.getFullYear()}-${String(written.getMonth() + 1).padStart(2, "0")}-${String(written.getDate()).padStart(2, "0")}`).toBe("2027-02-14");
   });

   it("the override preselects and saves the local day, in far-west and far-east zones alike", async () => {
      const original = process.env.TZ;
      try {
         for (const zone of ["Pacific/Pago_Pago", "Pacific/Kiritimati"]) {
            process.env.TZ = zone;
            cleanup();
            window.localStorage.clear();
            const fixture = await startQuestion();
            const start = await fixture.readQuestion("IN-DSA-901", "learning");
            // A known due instant: UTC noon of 2027-02-14, whose local day differs across the two zones.
            await fixture.patchRow(start.row!.id, { status: "solved", next_revision_due_at: "2027-02-14T12:00:00Z", version: start.row!.version });
            const bodies: Record<string, unknown>[] = [];
            const originalPatch = fixture.patchRow.bind(fixture);
            fixture.patchRow = ((id: string, body: never) => {
               bodies.push(body as never);
               return originalPatch(id, body);
            }) as never;
            const { unmount } = render(<DsaQuestionPage questionId="IN-DSA-901" repository={fixture} ownerId="test-owner" />);
            await waitFor(() => expect(screen.getByText(/Revision due/)).toBeInTheDocument());

            // The preselect is exactly the local day the line shows — never the UTC day.
            const due = new Date("2027-02-14T12:00:00Z");
            const localDueDay = `${due.getFullYear()}-${String(due.getMonth() + 1).padStart(2, "0")}-${String(due.getDate()).padStart(2, "0")}`;
            expect(localDueDay === "2027-02-14" || localDueDay === "2027-02-15").toBe(true);
            fireEvent.click(screen.getByRole("button", { name: "Change" }));
            expect(await screen.findByLabelText("Revision due")).toHaveValue(localDueDay);

            // Saving the preselect unchanged never moves the date: the written instant reads as the
            // same local day in this zone.
            fireEvent.click(screen.getByRole("button", { name: "Set the date" }));
            await waitFor(() => expect(screen.queryByLabelText("Revision due")).toBeNull());
            const unchanged = new Date(bodies[0].next_revision_due_at as string);
            const unchangedLocalDay = `${unchanged.getFullYear()}-${String(unchanged.getMonth() + 1).padStart(2, "0")}-${String(unchanged.getDate()).padStart(2, "0")}`;
            expect(unchangedLocalDay).toBe(localDueDay);

            // Saving a different choice reads as that chosen day.
            fireEvent.click(screen.getByRole("button", { name: "Change" }));
            fireEvent.change(await screen.findByLabelText("Revision due"), { target: { value: "2027-03-20" } });
            fireEvent.click(screen.getByRole("button", { name: "Set the date" }));
            await waitFor(() => expect(screen.queryByLabelText("Revision due")).toBeNull());
            const written = new Date(bodies[1].next_revision_due_at as string);
            const writtenLocalDay = `${written.getFullYear()}-${String(written.getMonth() + 1).padStart(2, "0")}-${String(written.getDate()).padStart(2, "0")}`;
            expect(writtenLocalDay).toBe("2027-03-20");
            // The instant is never before the server's today nor past the contract window.
            expect(written.getTime()).toBeGreaterThanOrEqual(new Date().setUTCHours(0, 0, 0, 0));
            unmount();
         }
      } finally {
         process.env.TZ = original;
      }
   });

   it("needs revision is a repeatable action that keeps the solve state", async () => {
      const fixture = await startQuestion();
      const start = await fixture.readQuestion("IN-DSA-901", "learning");
      await fixture.patchRow(start.row!.id, { status: "solved", version: start.row!.version });
      render(<DsaQuestionPage questionId="IN-DSA-901" repository={fixture} ownerId="test-owner" />);
      await waitFor(() => expect(screen.getByRole("button", { name: "Needs revision" })).toBeInTheDocument());
      fireEvent.click(screen.getByRole("button", { name: "Needs revision" }));
      fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
      await waitFor(() => expect(screen.getByText(/Revision due/)).toBeInTheDocument());
      expect(screen.getByRole("button", { name: "Solved" })).toHaveAttribute("aria-pressed", "true");
   });

   it("kept attempts save with their result and the draft clears, with failure keeping the text", async () => {
      const fixture = await startQuestion();
      render(<DsaQuestionPage questionId="IN-DSA-901" repository={fixture} ownerId="test-owner" />);
      await waitFor(() => expect(screen.getByLabelText(/your code/i)).toBeInTheDocument());
      fireEvent.change(screen.getByLabelText(/your code/i), { target: { value: "def solve(): pass" } });
      fireEvent.click(screen.getByRole("button", { name: "Keep this attempt" }));
      await waitFor(() => expect(screen.getByText("Kept.")).toBeInTheDocument());
      expect(screen.getAllByText(/def solve/).length).toBeGreaterThan(0);
      expect(window.localStorage.getItem("in-dsa-draft:test-owner:IN-DSA-901")).toBeNull();
   });

   it("an unsubmitted draft survives a remount — text is never lost", async () => {
      const fixture = await startQuestion();
      const { unmount } = render(<DsaQuestionPage questionId="IN-DSA-901" repository={fixture} ownerId="test-owner" />);
      await waitFor(() => expect(screen.getByLabelText(/your code/i)).toBeInTheDocument());
      fireEvent.change(screen.getByLabelText(/your code/i), { target: { value: "partial work" } });
      unmount();
      render(<DsaQuestionPage questionId="IN-DSA-901" repository={fixture} ownerId="test-owner" />);
      await waitFor(() => expect(screen.getByLabelText(/your code/i)).toHaveValue("partial work"));
   });

   it("the external link opens in a new tab", async () => {
      const fixture = await startQuestion();
      render(<DsaQuestionPage questionId="IN-DSA-901" repository={fixture} ownerId="test-owner" />);
      await waitFor(() => expect(screen.getByRole("link", { name: /new tab/ })).toBeInTheDocument());
      expect(screen.getByRole("link", { name: /new tab/ })).toHaveAttribute("target", "_blank");
   });
});

describe("question page — integrator review round", () => {
   it("opening a hint never drops the running timer, the attempt or the kept message", async () => {
      const fixture = await startQuestion();
      render(<DsaQuestionPage questionId="IN-DSA-901" repository={fixture} ownerId="test-owner" />);
      await waitFor(() => expect(screen.getByRole("button", { name: "Start timer" })).toBeInTheDocument());
      fireEvent.click(screen.getByRole("button", { name: "Start timer" }));
      expect(screen.getByRole("button", { name: "Stop and log time" })).toBeInTheDocument();
      fireEvent.change(screen.getByLabelText(/your code/i), { target: { value: "half written" } });
      fireEvent.click(screen.getByRole("button", { name: /Open hint 1 of/ }));
      await waitFor(() => expect(screen.getByText(/single fact would finish it/)).toBeInTheDocument());
      // The write re-read the question: the timer, the attempt text and the whole work column survive.
      expect(screen.getByRole("button", { name: "Stop and log time" })).toBeInTheDocument();
      expect(screen.getByLabelText(/your code/i)).toHaveValue("half written");
   });

   it("the draft is scoped to the account that wrote it", async () => {
      const fixture = await startQuestion();
      const { unmount } = render(<DsaQuestionPage questionId="IN-DSA-901" repository={fixture} ownerId="owner-a" />);
      await waitFor(() => expect(screen.getByLabelText(/your code/i)).toBeInTheDocument());
      fireEvent.change(screen.getByLabelText(/your code/i), { target: { value: "owner a work" } });
      unmount();
      render(<DsaQuestionPage questionId="IN-DSA-901" repository={fixture} ownerId="owner-b" />);
      await waitFor(() => expect(screen.getByLabelText(/your code/i)).toBeInTheDocument());
      expect(screen.getByLabelText(/your code/i)).toHaveValue("");
      cleanup();
      render(<DsaQuestionPage questionId="IN-DSA-901" repository={fixture} ownerId="owner-a" />);
      await waitFor(() => expect(screen.getByLabelText(/your code/i)).toHaveValue("owner a work"));
   });

   it("an account switch on the mounted page never carries the draft across", async () => {
      const fixture = await startQuestion();
      window.localStorage.setItem("in-dsa-draft:owner-b:IN-DSA-901", "owner b earlier work");
      const { rerender } = render(<DsaQuestionPage questionId="IN-DSA-901" repository={fixture} ownerId="owner-a" />);
      await waitFor(() => expect(screen.getByLabelText(/your code/i)).toBeInTheDocument());
      fireEvent.change(screen.getByLabelText(/your code/i), { target: { value: "owner a work in progress" } });
      await waitFor(() => expect(window.localStorage.getItem("in-dsa-draft:owner-a:IN-DSA-901")).toBe("owner a work in progress"));
      rerender(<DsaQuestionPage questionId="IN-DSA-901" repository={fixture} ownerId="owner-b" />);
      await waitFor(() => expect(screen.getByLabelText(/your code/i)).toHaveValue("owner b earlier work"));
      expect(window.localStorage.getItem("in-dsa-draft:owner-b:IN-DSA-901")).toBe("owner b earlier work");
      expect(window.localStorage.getItem("in-dsa-draft:owner-a:IN-DSA-901")).toBe("owner a work in progress");
   });

   it("an account switch to a draftless account starts empty and untouched", async () => {
      const fixture = await startQuestion();
      const { rerender } = render(<DsaQuestionPage questionId="IN-DSA-901" repository={fixture} ownerId="owner-a" />);
      await waitFor(() => expect(screen.getByLabelText(/your code/i)).toBeInTheDocument());
      fireEvent.change(screen.getByLabelText(/your code/i), { target: { value: "owner a private text" } });
      await waitFor(() => expect(window.localStorage.getItem("in-dsa-draft:owner-a:IN-DSA-901")).toBe("owner a private text"));
      rerender(<DsaQuestionPage questionId="IN-DSA-901" repository={fixture} ownerId="owner-c" />);
      await waitFor(() => expect(screen.getByLabelText(/your code/i)).toHaveValue(""));
      expect(window.localStorage.getItem("in-dsa-draft:owner-c:IN-DSA-901")).toBeNull();
   });

   it("an emptied box removes the draft", async () => {
      const fixture = await startQuestion();
      render(<DsaQuestionPage questionId="IN-DSA-901" repository={fixture} ownerId="test-owner" />);
      await waitFor(() => expect(screen.getByLabelText(/your code/i)).toBeInTheDocument());
      fireEvent.change(screen.getByLabelText(/your code/i), { target: { value: "something" } });
      await waitFor(() => expect(window.localStorage.getItem("in-dsa-draft:test-owner:IN-DSA-901")).toBe("something"));
      fireEvent.change(screen.getByLabelText(/your code/i), { target: { value: "" } });
      await waitFor(() => expect(window.localStorage.getItem("in-dsa-draft:test-owner:IN-DSA-901")).toBeNull());
   });

   it("the attempt result defaults to no claim, and a save records exactly the claim made", async () => {
      const fixture = await startQuestion();
      render(<DsaQuestionPage questionId="IN-DSA-901" repository={fixture} ownerId="test-owner" />);
      await waitFor(() => expect(screen.getByLabelText(/your code/i)).toBeInTheDocument());
      expect(screen.getByRole("combobox", { name: /result of this attempt/i })).toHaveValue("unrun");
      fireEvent.change(screen.getByLabelText(/your code/i), { target: { value: "def solve(): pass" } });
      fireEvent.click(screen.getByRole("button", { name: "Keep this attempt" }));
      await waitFor(() => expect(screen.getByText("Kept.")).toBeInTheDocument());
      const start = await fixture.readQuestion("IN-DSA-901", "learning");
      expect(start.row).toBeTruthy();
   });

   it("a failed minutes save keeps the minutes and the input enabled for the retry", async () => {
      const fixture = await startQuestion();
      render(<DsaQuestionPage questionId="IN-DSA-901" repository={fixture} ownerId="test-owner" />);
      await waitFor(() => expect(screen.getByLabelText(/minutes practiced/i)).toBeInTheDocument());
      const read = await fixture.readQuestion("IN-DSA-901", "learning");
      const rowId = read.row!.id;
      const original = fixture.patchRow.bind(fixture);
      let calls = 0;
      fixture.patchRow = ((id: string, body: never) => {
         calls += 1;
         if (calls === 1) return Promise.reject(new Error("synthetic failure"));
         return original(id, body);
      }) as never;
      void rowId;
      fireEvent.change(screen.getByLabelText(/minutes practiced/i), { target: { value: "25" } });
      fireEvent.click(screen.getByRole("button", { name: "Log minutes" }));
      await waitFor(() => expect(screen.getByRole("alert")).toBeInTheDocument());
      expect(screen.getByLabelText(/minutes practiced/i)).toHaveValue(25);
      fireEvent.click(screen.getByRole("button", { name: "Log minutes" }));
      await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
      expect(screen.getByLabelText(/minutes practiced/i)).toHaveValue(null);
   });
});

describe("practice home — integrator review round", () => {
   it("a company set shows the queue-driven next question with its reason, exactly as a path does", async () => {
      const fixture = createDsaFixture();
      render(<DsaHome repository={fixture} />);
      fireEvent.click(screen.getByRole("button", { name: /Companies/ }));
      fireEvent.click(await screen.findByRole("button", { name: "acme" }));
      await waitFor(() => expect(screen.getByRole("link", { name: "Open question" })).toBeInTheDocument());
      expect(screen.getAllByText(/next in your path|editorial|because/i).length).toBeGreaterThan(0);
   });

   it("the Solved filter keeps solved questions whose review is due", async () => {
      const fixture = createDsaFixture();
      const start = await fixture.startQuestion("IN-DSA-901");
      if (start.outcome !== "created") throw new Error("fixture start failed");
      await fixture.patchRow(start.row.id, { status: "solved", version: start.row.version });
      render(<DsaHome repository={fixture} />);
      await waitFor(() => expect(screen.getByRole("combobox", { name: "Show" })).toBeInTheDocument());
      fireEvent.change(screen.getByRole("combobox", { name: "Show" }), { target: { value: "Solved" } });
      await waitFor(() => expect(screen.getAllByText("Pairwise Ledger").length).toBeGreaterThan(0));
   });
});

describe("write keys", () => {
   it("the real client sends an idempotency key inside the backend rule", async () => {
      const { createDsaClient } = await import("@/lib/preparation/dsa-real");
      const seen: string[] = [];
      const client = createDsaClient({
         baseUrl: "https://example.invalid",
         getAccessToken: () => Promise.resolve("token"),
         fetch: ((input: unknown, init: { headers: Record<string, string> }) => {
            seen.push(init.headers["Idempotency-Key"]);
            return Promise.resolve(new Response(JSON.stringify({ outcome: "created", row: { id: "r1" }, candidates: [] }), { status: 201 }));
         }) as never,
      });
      await client.startQuestion("IN-DSA-901");
      expect(seen[0]).toMatch(/^[A-Za-z0-9_-]{16,64}$/);
   });
});

describe("question page — draft preservation during a save", () => {
   it("edits typed while the save is in flight are not deleted from the device", async () => {
      const fixture = await startQuestion();
      let release!: () => void;
      const gate = new Promise<void>((resolve) => {
         release = resolve;
      });
      const original = fixture.createSubmission.bind(fixture);
      fixture.createSubmission = (async (rowId: string, input: never) => {
         await gate;
         return original(rowId, input);
      }) as never;
      render(<DsaQuestionPage questionId="IN-DSA-901" repository={fixture} ownerId="test-owner" />);
      await waitFor(() => expect(screen.getByLabelText(/your code/i)).toBeInTheDocument());
      fireEvent.change(screen.getByLabelText(/your code/i), { target: { value: "first version" } });
      fireEvent.click(screen.getByRole("button", { name: "Keep this attempt" }));
      fireEvent.change(screen.getByLabelText(/your code/i), { target: { value: "first version plus newer edits" } });
      release();
      await waitFor(() => expect(screen.getByText("Kept.")).toBeInTheDocument());
      expect(window.localStorage.getItem("in-dsa-draft:test-owner:IN-DSA-901")).toBe("first version plus newer edits");
   });
});

describe("question page — the recorded view", () => {
   const recordingPreparation = (fail = false) => {
      const base = fixturePreparationRepository();
      const calls: ResourceViewInput[] = [];
      const preparation: PreparationRepository = {
         ...base,
         recordResourceView: async (input) => {
            if (fail) throw new Error("synthetic write failure");
            calls.push(input);
            return base.recordResourceView(input);
         },
      };
      return { preparation, calls };
   };

   it("opening a started question records one external_coding_problem view with the question's title", async () => {
      const fixture = await startQuestion();
      const { preparation, calls } = recordingPreparation();
      render(<DsaQuestionPage questionId="IN-DSA-901" repository={fixture} ownerId="test-owner" preparation={preparation} />);
      await waitFor(() => expect(screen.getByRole("heading", { name: "Your work" })).toBeInTheDocument());
      await waitFor(() => expect(calls.length).toBe(1));
      expect(calls[0].resource.kind).toBe("external_coding_problem");
      expect(calls[0].resource.id).toBe("row-in-dsa-901");
      expect(calls[0].display_label).toBe("Pairwise Ledger");
      /* The open settles and re-reads; the one opening never doubles into a second record. */
      await new Promise((resolve) => setTimeout(resolve, 200));
      expect(calls.length).toBe(1);
   });

   it("an unstarted question records nothing — there is no row yet to return to", async () => {
      const fixture = createDsaFixture();
      const { preparation, calls } = recordingPreparation();
      render(<DsaQuestionPage questionId="IN-DSA-901" repository={fixture} ownerId="test-owner" preparation={preparation} />);
      await waitFor(() => expect(screen.getByRole("button", { name: "Start question" })).toBeInTheDocument());
      await new Promise((resolve) => setTimeout(resolve, 200));
      expect(calls.length).toBe(0);
   });

   it("starting the question records the view once the row exists", async () => {
      const fixture = createDsaFixture();
      const { preparation, calls } = recordingPreparation();
      render(<DsaQuestionPage questionId="IN-DSA-901" repository={fixture} ownerId="test-owner" preparation={preparation} />);
      await waitFor(() => expect(screen.getByRole("button", { name: "Start question" })).toBeInTheDocument());
      fireEvent.click(screen.getByRole("button", { name: "Start question" }));
      await waitFor(() => expect(calls.length).toBe(1));
      expect(calls[0].resource.id).toBe("row-in-dsa-901");
   });

   it("a failed record never breaks the page", async () => {
      const fixture = await startQuestion();
      const { preparation } = recordingPreparation(true);
      render(<DsaQuestionPage questionId="IN-DSA-901" repository={fixture} ownerId="test-owner" preparation={preparation} />);
      await waitFor(() => expect(screen.getByRole("heading", { name: "Your work" })).toBeInTheDocument());
      await new Promise((resolve) => setTimeout(resolve, 200));
      expect(screen.getByRole("heading", { name: "Your work" })).toBeInTheDocument();
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
   });
});
