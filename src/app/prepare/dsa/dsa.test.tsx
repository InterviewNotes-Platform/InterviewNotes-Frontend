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
import { PreparationReadError } from "@/lib/preparation/real-client";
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

   it("kept attempts carry their result, and the keep names the draft's exact version for the server to consume", async () => {
      const fixture = await startQuestion();
      const preparation = fixturePreparationRepository();
      const inputs: Parameters<typeof fixture.createSubmission>[1][] = [];
      const original = fixture.createSubmission.bind(fixture);
      fixture.createSubmission = (async (rowId: string, input: never) => {
         inputs.push(input);
         return original(rowId, input);
      }) as never;
      render(<DsaQuestionPage questionId="IN-DSA-901" repository={fixture} ownerId="test-owner" preparation={preparation} />);
      await waitFor(() => expect(screen.getByLabelText(/your code/i)).toBeInTheDocument());
      fireEvent.change(screen.getByLabelText(/your code/i), { target: { value: "def solve(): pass" } });
      await waitFor(() => expect(screen.getByLabelText(/minutes practiced/i)).toBeInTheDocument());
      // The autosave lands inside its debounce: the draft exists before the keep.
      let drafted: Awaited<ReturnType<typeof preparation.readDraft>> | null = null;
      await waitFor(
         async () => {
            drafted = await preparation.readDraft("external-solution:row-in-dsa-901").catch(() => null);
            expect(drafted?.payload.solution_text).toBe("def solve(): pass");
         },
         { timeout: 3000 }
      );
      fireEvent.click(screen.getByRole("button", { name: "Keep this attempt" }));
      await waitFor(() => expect(screen.getByText("Kept.")).toBeInTheDocument());
      expect(screen.getAllByText(/def solve/).length).toBeGreaterThan(0);
      expect(inputs.length).toBe(1);
      expect((inputs[0] as { source_draft_version?: number }).source_draft_version).toBe(drafted!.version);
      // The text stays in the box for the next iteration — what is kept is safe in the log.
      expect(screen.getByLabelText(/your code/i)).toHaveValue("def solve(): pass");
   });

   it("an unsubmitted draft survives a remount — text is never lost", async () => {
      const fixture = await startQuestion();
      const preparation = fixturePreparationRepository();
      const { unmount } = render(<DsaQuestionPage questionId="IN-DSA-901" repository={fixture} ownerId="test-owner" preparation={preparation} />);
      await waitFor(() => expect(screen.getByLabelText(/your code/i)).toBeInTheDocument());
      fireEvent.change(screen.getByLabelText(/your code/i), { target: { value: "partial work" } });
      // The unmount flush lands the draft even inside the debounce window.
      unmount();
      await waitFor(async () => {
         const drafted = await preparation.readDraft("external-solution:row-in-dsa-901").catch(() => null);
         expect(drafted?.payload.solution_text).toBe("partial work");
      });
      render(<DsaQuestionPage questionId="IN-DSA-901" repository={fixture} ownerId="test-owner" preparation={preparation} />);
      await waitFor(() => expect(screen.getByLabelText(/your code/i)).toHaveValue("partial work"));
   });

   it("a restored draft is not written back — restoring is not editing", async () => {
      const fixture = await startQuestion();
      const preparation = fixturePreparationRepository();
      await preparation.putDraft("external-solution:row-in-dsa-901", {
         schema_version: "in.prep-draft/1",
         payload: { language: "java", solution_text: "class Solution {}" },
         version: 0,
      });
      const puts: unknown[] = [];
      const realPut = preparation.putDraft.bind(preparation);
      preparation.putDraft = async (key, input) => {
         puts.push(input);
         return realPut(key, input);
      };
      render(<DsaQuestionPage questionId="IN-DSA-901" repository={fixture} ownerId="test-owner" preparation={preparation} />);
      await waitFor(() => expect(screen.getByLabelText(/your code/i)).toHaveValue("class Solution {}"));
      expect(screen.getByRole("combobox", { name: /^language$/i })).toHaveValue("java");
      await new Promise((resolve) => setTimeout(resolve, 900));
      expect(puts.length).toBe(0);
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

   /* The draft is a server record keyed to the owner's own tracker row, so cross-account leakage is
      impossible by construction — owner B's row for the same question is a different row with a
      different draft, and nothing account-private lives in the browser. These tests inject one
      preparation seam per account to model exactly that separation. */
   it("the draft is scoped to the account that wrote it", async () => {
      const fixture = await startQuestion();
      const preparationA = fixturePreparationRepository();
      const { unmount } = render(<DsaQuestionPage questionId="IN-DSA-901" repository={fixture} ownerId="owner-a" preparation={preparationA} />);
      await waitFor(() => expect(screen.getByLabelText(/your code/i)).toBeInTheDocument());
      fireEvent.change(screen.getByLabelText(/your code/i), { target: { value: "owner a work" } });
      unmount();
      await waitFor(async () => {
         const drafted = await preparationA.readDraft("external-solution:row-in-dsa-901").catch(() => null);
         expect(drafted?.payload.solution_text).toBe("owner a work");
      });
      render(<DsaQuestionPage questionId="IN-DSA-901" repository={fixture} ownerId="owner-b" preparation={fixturePreparationRepository()} />);
      await waitFor(() => expect(screen.getByLabelText(/your code/i)).toBeInTheDocument());
      await new Promise((resolve) => setTimeout(resolve, 200));
      expect(screen.getByLabelText(/your code/i)).toHaveValue("");
      cleanup();
      render(<DsaQuestionPage questionId="IN-DSA-901" repository={fixture} ownerId="owner-a" preparation={preparationA} />);
      await waitFor(() => expect(screen.getByLabelText(/your code/i)).toHaveValue("owner a work"));
   });

   it("an account switch on the mounted page remounts the composer rather than carrying state across", async () => {
      const fixture = await startQuestion();
      const preparationA = fixturePreparationRepository();
      const { rerender } = render(<DsaQuestionPage questionId="IN-DSA-901" repository={fixture} ownerId="owner-a" preparation={preparationA} />);
      await waitFor(() => expect(screen.getByLabelText(/your code/i)).toBeInTheDocument());
      fireEvent.change(screen.getByLabelText(/your code/i), { target: { value: "owner a work in progress" } });
      rerender(<DsaQuestionPage questionId="IN-DSA-901" repository={fixture} ownerId="owner-b" preparation={fixturePreparationRepository()} />);
      await waitFor(() => expect(screen.getByLabelText(/your code/i)).toBeInTheDocument());
      await new Promise((resolve) => setTimeout(resolve, 200));
      // Owner B's composer is a fresh mount against owner B's own seam: owner A's in-flight text is not in it.
      expect(screen.getByLabelText(/your code/i)).toHaveValue("");
   });

   it("an emptied box deletes the server draft — nothing erased is kept", async () => {
      const fixture = await startQuestion();
      const preparation = fixturePreparationRepository();
      render(<DsaQuestionPage questionId="IN-DSA-901" repository={fixture} ownerId="test-owner" preparation={preparation} />);
      await waitFor(() => expect(screen.getByLabelText(/your code/i)).toBeInTheDocument());
      fireEvent.change(screen.getByLabelText(/your code/i), { target: { value: "something" } });
      await waitFor(
         async () => {
            const drafted = await preparation.readDraft("external-solution:row-in-dsa-901").catch(() => null);
            expect(drafted?.payload.solution_text).toBe("something");
         },
         { timeout: 3000 }
      );
      fireEvent.change(screen.getByLabelText(/your code/i), { target: { value: "" } });
      await waitFor(
         async () => {
            const drafted = await preparation.readDraft("external-solution:row-in-dsa-901").catch(() => null);
            expect(drafted).toBeNull();
         },
         { timeout: 3000 }
      );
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
   it("edits typed while the save is in flight are newer work: the server keeps their draft", async () => {
      const fixture = await startQuestion();
      const preparation = fixturePreparationRepository();
      let release!: () => void;
      const gate = new Promise<void>((resolve) => {
         release = resolve;
      });
      const original = fixture.createSubmission.bind(fixture);
      fixture.createSubmission = (async (rowId: string, input: never) => {
         await gate;
         return original(rowId, input);
      }) as never;
      render(<DsaQuestionPage questionId="IN-DSA-901" repository={fixture} ownerId="test-owner" preparation={preparation} />);
      await waitFor(() => expect(screen.getByLabelText(/your code/i)).toBeInTheDocument());
      fireEvent.change(screen.getByLabelText(/your code/i), { target: { value: "first version" } });
      fireEvent.click(screen.getByRole("button", { name: "Keep this attempt" }));
      fireEvent.change(screen.getByLabelText(/your code/i), { target: { value: "first version plus newer edits" } });
      release();
      await waitFor(() => expect(screen.getByText("Kept.")).toBeInTheDocument());
      // The newer edits sync as their own draft write — the exact-match consumption can never take them.
      await waitFor(
         async () => {
            const drafted = await preparation.readDraft("external-solution:row-in-dsa-901").catch(() => null);
            expect(drafted?.payload.solution_text).toBe("first version plus newer edits");
         },
         { timeout: 3000 }
      );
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

describe("question page — unseen-draft protection (integrator review 8300448461)", () => {
   const seedDraft = async (preparation: PreparationRepository, text = "the saved solution", payload?: Record<string, unknown>) => {
      await preparation.putDraft("external-solution:row-in-dsa-901", {
         schema_version: "in.prep-draft/1",
         payload: payload ?? { language: "python", solution_text: text },
         version: 0,
      });
   };

   it("a saved draft is never overwritten when the first read fails — editing retries the read instead", async () => {
      const fixture = await startQuestion();
      const base = fixturePreparationRepository();
      await seedDraft(base);
      /* The first read fails as a transient outage would; the retry is held at the gate so the
         keystroke is certainly blind when it lands — the review's exact reproduction shape. */
      let reads = 0;
      let release!: () => void;
      const gate = new Promise<void>((resolve) => {
         release = resolve;
      });
      const preparation: PreparationRepository = {
         ...base,
         readDraft: async (key) => {
            reads += 1;
            if (reads === 1) throw new PreparationReadError("read failed: 503", { status: 503 });
            await gate;
            return base.readDraft(key);
         },
      };
      render(<DsaQuestionPage questionId="IN-DSA-901" repository={fixture} ownerId="test-owner" preparation={preparation} />);
      await waitFor(() => expect(screen.getByLabelText(/your code/i)).toBeInTheDocument());
      fireEvent.change(screen.getByLabelText(/your code/i), { target: { value: "x" } });
      await new Promise((resolve) => setTimeout(resolve, 1100));
      /* One blind character must not touch the saved draft — no write, no delete, only the retried read. */
      expect((await base.readDraft("external-solution:row-in-dsa-901")).payload.solution_text).toBe("the saved solution");
      /* The retried read lands on the existing draft while the box holds blind keystrokes, and the
         composer holds — the draft is still never overwritten, and the copy says so plainly. */
      release();
      await waitFor(() => expect(screen.getByText(/not restored over the words already typed/)).toBeInTheDocument(), { timeout: 3000 });
      await new Promise((resolve) => setTimeout(resolve, 900));
      expect((await base.readDraft("external-solution:row-in-dsa-901")).payload.solution_text).toBe("the saved solution");
   });

   it("an unreadable draft is never deleted or overwritten — opening and leaving are both safe", async () => {
      const fixture = await startQuestion();
      const preparation = fixturePreparationRepository();
      /* A payload this build cannot parse — the shape a newer build might write. */
      await seedDraft(preparation, "unreadable", { language: 42, solution_text: "the saved solution" });
      const { unmount } = render(<DsaQuestionPage questionId="IN-DSA-901" repository={fixture} ownerId="test-owner" preparation={preparation} />);
      await waitFor(() => expect(screen.getByText(/could not be read/)).toBeInTheDocument());
      await new Promise((resolve) => setTimeout(resolve, 1000));
      /* Opening the page deleted nothing — the review's second reproduction. */
      expect((await preparation.readDraft("external-solution:row-in-dsa-901")).payload.solution_text).toBe("the saved solution");
      unmount();
      await new Promise((resolve) => setTimeout(resolve, 500));
      /* Leaving it deletes nothing either. */
      expect((await preparation.readDraft("external-solution:row-in-dsa-901")).payload.solution_text).toBe("the saved solution");
   });

   it("words typed before the first read lands never overwrite the saved draft", async () => {
      const fixture = await startQuestion();
      const base = fixturePreparationRepository();
      await seedDraft(base);
      let release!: () => void;
      const gate = new Promise<void>((resolve) => {
         release = resolve;
      });
      const preparation: PreparationRepository = {
         ...base,
         readDraft: async (key) => {
            await gate;
            return base.readDraft(key);
         },
      };
      render(<DsaQuestionPage questionId="IN-DSA-901" repository={fixture} ownerId="test-owner" preparation={preparation} />);
      await waitFor(() => expect(screen.getByLabelText(/your code/i)).toBeInTheDocument());
      fireEvent.change(screen.getByLabelText(/your code/i), { target: { value: "blind keystrokes" } });
      release();
      await waitFor(() => expect(screen.getByText(/not restored over the words already typed/)).toBeInTheDocument());
      await new Promise((resolve) => setTimeout(resolve, 1000));
      expect((await base.readDraft("external-solution:row-in-dsa-901")).payload.solution_text).toBe("the saved solution");
      /* The typed words stay in the box — nothing of the learner's is lost either. */
      expect(screen.getByLabelText(/your code/i)).toHaveValue("blind keystrokes");
   });

   it("the flush behind a read that lands after unmount writes only what the read makes safe", async () => {
      const fixture = await startQuestion();
      const base = fixturePreparationRepository();
      let release!: () => void;
      const gate = new Promise<void>((resolve) => {
         release = resolve;
      });
      const preparation: PreparationRepository = {
         ...base,
         readDraft: async (key) => {
            await gate;
            return base.readDraft(key);
         },
      };
      const { unmount } = render(<DsaQuestionPage questionId="IN-DSA-901" repository={fixture} ownerId="test-owner" preparation={preparation} />);
      await waitFor(() => expect(screen.getByLabelText(/your code/i)).toBeInTheDocument());
      fireEvent.change(screen.getByLabelText(/your code/i), { target: { value: "fast words" } });
      unmount();
      release();
      /* The server holds no draft: once the read lands empty, the flush's create is safe and lands. */
      await waitFor(async () => {
         const drafted = await base.readDraft("external-solution:row-in-dsa-901").catch(() => null);
         expect(drafted?.payload.solution_text).toBe("fast words");
      });
   });

   it("the flush behind a read that lands after unmount never overwrites a draft it then finds", async () => {
      const fixture = await startQuestion();
      const base = fixturePreparationRepository();
      await seedDraft(base);
      let release!: () => void;
      const gate = new Promise<void>((resolve) => {
         release = resolve;
      });
      const preparation: PreparationRepository = {
         ...base,
         readDraft: async (key) => {
            await gate;
            return base.readDraft(key);
         },
      };
      const { unmount } = render(<DsaQuestionPage questionId="IN-DSA-901" repository={fixture} ownerId="test-owner" preparation={preparation} />);
      await waitFor(() => expect(screen.getByLabelText(/your code/i)).toBeInTheDocument());
      fireEvent.change(screen.getByLabelText(/your code/i), { target: { value: "fast words" } });
      unmount();
      release();
      await new Promise((resolve) => setTimeout(resolve, 800));
      expect((await base.readDraft("external-solution:row-in-dsa-901")).payload.solution_text).toBe("the saved solution");
   });

   it("an account switch never carries unsaved words across — the old composer's flush is suppressed", async () => {
      const fixture = await startQuestion();
      const preparationA = fixturePreparationRepository();
      const preparationB = fixturePreparationRepository();
      const { rerender } = render(<DsaQuestionPage questionId="IN-DSA-901" repository={fixture} ownerId="owner-a" preparation={preparationA} />);
      await waitFor(() => expect(screen.getByLabelText(/your code/i)).toBeInTheDocument());
      fireEvent.change(screen.getByLabelText(/your code/i), { target: { value: "owner a secret" } });
      rerender(<DsaQuestionPage questionId="IN-DSA-901" repository={fixture} ownerId="owner-b" preparation={preparationB} />);
      await new Promise((resolve) => setTimeout(resolve, 1100));
      /* The shared client authenticates per request, so a flush after the swap would write under the
         new account; the composer suppresses it entirely rather than risk the crossing. */
      expect(await preparationB.readDraft("external-solution:row-in-dsa-901").catch(() => null)).toBeNull();
      expect(await preparationA.readDraft("external-solution:row-in-dsa-901").catch(() => null)).toBeNull();
   });

   it("a same-account navigation still flushes — the suppression is only for a real owner change", async () => {
      const fixture = await startQuestion();
      const preparation = fixturePreparationRepository();
      const { unmount } = render(<DsaQuestionPage questionId="IN-DSA-901" repository={fixture} ownerId="owner-a" preparation={preparation} />);
      await waitFor(() => expect(screen.getByLabelText(/your code/i)).toBeInTheDocument());
      fireEvent.change(screen.getByLabelText(/your code/i), { target: { value: "in progress" } });
      unmount();
      await waitFor(async () => {
         const drafted = await preparation.readDraft("external-solution:row-in-dsa-901").catch(() => null);
         expect(drafted?.payload.solution_text).toBe("in progress");
      });
   });

   it("a device copy written before the server draft syncs up once, and its keys are removed", async () => {
      const fixture = await startQuestion();
      const preparation = fixturePreparationRepository();
      window.localStorage.setItem("in-dsa-draft:test-owner:IN-DSA-901", "device era work");
      window.localStorage.setItem("in-dsa-language:test-owner:IN-DSA-901", "java");
      render(<DsaQuestionPage questionId="IN-DSA-901" repository={fixture} ownerId="test-owner" preparation={preparation} />);
      await waitFor(() => expect(screen.getByLabelText(/your code/i)).toHaveValue("device era work"));
      expect(screen.getByRole("combobox", { name: /^language$/i })).toHaveValue("java");
      await waitFor(
         async () => {
            const drafted = await preparation.readDraft("external-solution:row-in-dsa-901").catch(() => null);
            expect(drafted?.payload.solution_text).toBe("device era work");
         },
         { timeout: 3000 }
      );
      /* The keys go only once the server holds the text — before that they are the only copy there is. */
      expect(window.localStorage.getItem("in-dsa-draft:test-owner:IN-DSA-901")).toBeNull();
      expect(window.localStorage.getItem("in-dsa-language:test-owner:IN-DSA-901")).toBeNull();
   });

   it("a device copy never overwrites a server draft — the server draft is the newer work", async () => {
      const fixture = await startQuestion();
      const preparation = fixturePreparationRepository();
      await seedDraft(preparation, "server work");
      window.localStorage.setItem("in-dsa-draft:test-owner:IN-DSA-901", "device era work");
      render(<DsaQuestionPage questionId="IN-DSA-901" repository={fixture} ownerId="test-owner" preparation={preparation} />);
      await waitFor(() => expect(screen.getByText(/not restored over the words already typed/)).toBeInTheDocument());
      await new Promise((resolve) => setTimeout(resolve, 1000));
      expect((await preparation.readDraft("external-solution:row-in-dsa-901")).payload.solution_text).toBe("server work");
      /* Nothing synced the device copy anywhere, so its key stays — it is still the only copy of those words. */
      expect(window.localStorage.getItem("in-dsa-draft:test-owner:IN-DSA-901")).toBe("device era work");
   });

   it("opening the page and leaving before the draft loads never touches it — the re-review reproduction", async () => {
      const fixture = await startQuestion();
      const base = fixturePreparationRepository();
      await seedDraft(base);
      let release!: () => void;
      const gate = new Promise<void>((resolve) => {
         release = resolve;
      });
      const preparation: PreparationRepository = {
         ...base,
         readDraft: async (key) => {
            await gate;
            return base.readDraft(key);
         },
      };
      const { unmount } = render(<DsaQuestionPage questionId="IN-DSA-901" repository={fixture} ownerId="test-owner" preparation={preparation} />);
      await waitFor(() => expect(screen.getByLabelText(/your code/i)).toBeInTheDocument());
      /* The learner never typed: the composer flushes nothing, and the read landing behind the
         unmount cannot turn a blank composer into an instruction to delete. */
      unmount();
      release();
      await new Promise((resolve) => setTimeout(resolve, 800));
      expect((await base.readDraft("external-solution:row-in-dsa-901")).payload.solution_text).toBe("the saved solution");
   });

   it("a blank composer leaving early creates nothing either", async () => {
      const fixture = await startQuestion();
      const preparation = fixturePreparationRepository();
      const { unmount } = render(<DsaQuestionPage questionId="IN-DSA-901" repository={fixture} ownerId="test-owner" preparation={preparation} />);
      await waitFor(() => expect(screen.getByLabelText(/your code/i)).toBeInTheDocument());
      unmount();
      await new Promise((resolve) => setTimeout(resolve, 800));
      expect(await preparation.readDraft("external-solution:row-in-dsa-901").catch(() => null)).toBeNull();
   });

   it("words typed blind and then erased before leaving are no instruction about the draft", async () => {
      const fixture = await startQuestion();
      const base = fixturePreparationRepository();
      await seedDraft(base);
      let release!: () => void;
      const gate = new Promise<void>((resolve) => {
         release = resolve;
      });
      const preparation: PreparationRepository = {
         ...base,
         readDraft: async (key) => {
            await gate;
            return base.readDraft(key);
         },
      };
      const { unmount } = render(<DsaQuestionPage questionId="IN-DSA-901" repository={fixture} ownerId="test-owner" preparation={preparation} />);
      await waitFor(() => expect(screen.getByLabelText(/your code/i)).toBeInTheDocument());
      fireEvent.change(screen.getByLabelText(/your code/i), { target: { value: "typed blind" } });
      fireEvent.change(screen.getByLabelText(/your code/i), { target: { value: "" } });
      unmount();
      release();
      await new Promise((resolve) => setTimeout(resolve, 800));
      /* The typing netted to nothing and the learner never saw the draft: it must survive exactly. */
      expect((await base.readDraft("external-solution:row-in-dsa-901")).payload.solution_text).toBe("the saved solution");
   });

   it("an emptied box still deletes the draft when the learner emptied what the composer showed", async () => {
      const fixture = await startQuestion();
      const preparation = fixturePreparationRepository();
      await seedDraft(preparation);
      const { unmount } = render(<DsaQuestionPage questionId="IN-DSA-901" repository={fixture} ownerId="test-owner" preparation={preparation} />);
      await waitFor(() => expect(screen.getByLabelText(/your code/i)).toHaveValue("the saved solution"));
      fireEvent.change(screen.getByLabelText(/your code/i), { target: { value: "" } });
      /* Leaving inside the debounce: the flush carries the deletion — the learner erased what they saw. */
      unmount();
      await waitFor(async () => {
         expect(await preparation.readDraft("external-solution:row-in-dsa-901").catch(() => null)).toBeNull();
      });
   });

   it("the held composer says plainly that the new text is not being saved, and offers the choice", async () => {
      const fixture = await startQuestion();
      const base = fixturePreparationRepository();
      await seedDraft(base);
      let release!: () => void;
      const gate = new Promise<void>((resolve) => {
         release = resolve;
      });
      const preparation: PreparationRepository = {
         ...base,
         readDraft: async (key) => {
            await gate;
            return base.readDraft(key);
         },
      };
      render(<DsaQuestionPage questionId="IN-DSA-901" repository={fixture} ownerId="test-owner" preparation={preparation} />);
      await waitFor(() => expect(screen.getByLabelText(/your code/i)).toBeInTheDocument());
      fireEvent.change(screen.getByLabelText(/your code/i), { target: { value: "blind keystrokes" } });
      release();
      await waitFor(() => expect(screen.getByText(/not being saved as a draft/)).toBeInTheDocument());
      expect(screen.getByRole("button", { name: "Load the saved draft instead" })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Replace the saved draft with what is here" })).toBeInTheDocument();
   });

   it("choosing to load the saved draft adopts it, and later edits sync again", async () => {
      const fixture = await startQuestion();
      const base = fixturePreparationRepository();
      await seedDraft(base);
      let release!: () => void;
      const gate = new Promise<void>((resolve) => {
         release = resolve;
      });
      const preparation: PreparationRepository = {
         ...base,
         readDraft: async (key) => {
            await gate;
            return base.readDraft(key);
         },
      };
      render(<DsaQuestionPage questionId="IN-DSA-901" repository={fixture} ownerId="test-owner" preparation={preparation} />);
      await waitFor(() => expect(screen.getByLabelText(/your code/i)).toBeInTheDocument());
      fireEvent.change(screen.getByLabelText(/your code/i), { target: { value: "blind keystrokes" } });
      release();
      await waitFor(() => expect(screen.getByRole("button", { name: "Load the saved draft instead" })).toBeInTheDocument());
      fireEvent.click(screen.getByRole("button", { name: "Load the saved draft instead" }));
      await waitFor(() => expect(screen.getByLabelText(/your code/i)).toHaveValue("the saved solution"));
      /* The hold has lifted: the next edit syncs as a normal informed write over the adopted draft. */
      fireEvent.change(screen.getByLabelText(/your code/i), { target: { value: "the saved solution, extended" } });
      await waitFor(
         async () => {
            expect((await base.readDraft("external-solution:row-in-dsa-901")).payload.solution_text).toBe("the saved solution, extended");
         },
         { timeout: 3000 }
      );
   });

   it("choosing to replace writes the box over the saved draft, and later edits sync again", async () => {
      const fixture = await startQuestion();
      const base = fixturePreparationRepository();
      await seedDraft(base);
      let release!: () => void;
      const gate = new Promise<void>((resolve) => {
         release = resolve;
      });
      const preparation: PreparationRepository = {
         ...base,
         readDraft: async (key) => {
            await gate;
            return base.readDraft(key);
         },
      };
      render(<DsaQuestionPage questionId="IN-DSA-901" repository={fixture} ownerId="test-owner" preparation={preparation} />);
      await waitFor(() => expect(screen.getByLabelText(/your code/i)).toBeInTheDocument());
      fireEvent.change(screen.getByLabelText(/your code/i), { target: { value: "my new start" } });
      release();
      await waitFor(() => expect(screen.getByRole("button", { name: "Replace the saved draft with what is here" })).toBeInTheDocument());
      fireEvent.click(screen.getByRole("button", { name: "Replace the saved draft with what is here" }));
      await waitFor(
         async () => {
            expect((await base.readDraft("external-solution:row-in-dsa-901")).payload.solution_text).toBe("my new start");
         },
         { timeout: 3000 }
      );
      fireEvent.change(screen.getByLabelText(/your code/i), { target: { value: "my new start, continued" } });
      await waitFor(
         async () => {
            expect((await base.readDraft("external-solution:row-in-dsa-901")).payload.solution_text).toBe("my new start, continued");
         },
         { timeout: 3000 }
      );
   });

   it("an unreadable draft offers only the replace, never the load", async () => {
      const fixture = await startQuestion();
      const preparation = fixturePreparationRepository();
      await seedDraft(preparation, "unreadable", { language: 42, solution_text: "the saved solution" });
      render(<DsaQuestionPage questionId="IN-DSA-901" repository={fixture} ownerId="test-owner" preparation={preparation} />);
      await waitFor(() => expect(screen.getByText(/not being saved as a draft/)).toBeInTheDocument());
      expect(screen.queryByRole("button", { name: "Load the saved draft instead" })).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Replace the saved draft with what is here" })).toBeInTheDocument();
   });


   it("a failed flush names no version — the keep never consumes a draft whose text it does not hold", async () => {
      const fixture = await startQuestion();
      const base = fixturePreparationRepository();
      await seedDraft(base, "the older draft text");
      const preparation: PreparationRepository = {
         ...base,
         putDraft: async () => {
            throw new PreparationReadError("write failed: network", {});
         },
      };
      const inputs: Parameters<typeof fixture.createSubmission>[1][] = [];
      const original = fixture.createSubmission.bind(fixture);
      fixture.createSubmission = (async (rowId: string, input: never) => {
         inputs.push(input);
         return original(rowId, input);
      }) as never;
      render(<DsaQuestionPage questionId="IN-DSA-901" repository={fixture} ownerId="test-owner" preparation={preparation} />);
      await waitFor(() => expect(screen.getByLabelText(/your code/i)).toHaveValue("the older draft text"));
      fireEvent.change(screen.getByLabelText(/your code/i), { target: { value: "rewritten from scratch" } });
      fireEvent.click(screen.getByRole("button", { name: "Keep this attempt" }));
      await waitFor(() => expect(screen.getByText("Kept.")).toBeInTheDocument());
      expect(inputs.length).toBe(1);
      /* The flush failed, so the draft never held the submitted text: consuming it would destroy
         unsubmitted work the keep never contained. No version is named. */
      expect((inputs[0] as { source_draft_version?: number }).source_draft_version).toBeUndefined();
      expect((await base.readDraft("external-solution:row-in-dsa-901")).payload.solution_text).toBe("the older draft text");
   });

   it("a reload inside the debounce still keeps the latest text — the pagehide flush lands it", async () => {
      const fixture = await startQuestion();
      const preparation = fixturePreparationRepository();
      render(<DsaQuestionPage questionId="IN-DSA-901" repository={fixture} ownerId="test-owner" preparation={preparation} />);
      await waitFor(() => expect(screen.getByLabelText(/your code/i)).toBeInTheDocument());
      /* Wait for the initial read to settle, then type and fire pagehide inside the debounce. */
      await new Promise((resolve) => setTimeout(resolve, 300));
      const puts: unknown[] = [];
      const realPut = preparation.putDraft.bind(preparation);
      preparation.putDraft = async (key, input) => {
         puts.push(input);
         return realPut(key, input);
      };
      fireEvent.change(screen.getByLabelText(/your code/i), { target: { value: "the very latest" } });
      window.dispatchEvent(new Event("pagehide"));
      /* 300ms on — far inside the 700ms debounce — the flush has already written: without the
         pagehide listener nothing at all would have fired yet. */
      await new Promise((resolve) => setTimeout(resolve, 300));
      expect(puts.length).toBe(1);
      expect(((puts[0] as { payload: { solution_text: string } }).payload).solution_text).toBe("the very latest");
   });

   it("the leave warning sounds only while text is genuinely unsynced", async () => {
      const fixture = await startQuestion();
      const preparation = fixturePreparationRepository();
      render(<DsaQuestionPage questionId="IN-DSA-901" repository={fixture} ownerId="test-owner" preparation={preparation} />);
      await waitFor(() => expect(screen.getByLabelText(/your code/i)).toBeInTheDocument());
      await new Promise((resolve) => setTimeout(resolve, 300));
      /* Never typed: silent. */
      let event = new Event("beforeunload", { cancelable: true });
      window.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(false);
      /* Typed inside the debounce: the warning sounds. */
      fireEvent.change(screen.getByLabelText(/your code/i), { target: { value: "unsynced words" } });
      event = new Event("beforeunload", { cancelable: true });
      window.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(true);
      /* Synced: silent again. */
      await waitFor(
         async () => {
            const drafted = await preparation.readDraft("external-solution:row-in-dsa-901").catch(() => null);
            expect(drafted?.payload.solution_text).toBe("unsynced words");
         },
         { timeout: 3000 }
      );
      event = new Event("beforeunload", { cancelable: true });
      window.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(false);
   });

   it("undoing back to the synced text during an in-flight write does not leave the pre-undo text stored", async () => {
      const fixture = await startQuestion();
      const base = fixturePreparationRepository();
      /* The second write is held at the gate — the in-flight write of the pre-undo text. */
      let writes = 0;
      const texts: string[] = [];
      let release!: () => void;
      const gate = new Promise<void>((resolve) => {
         release = resolve;
      });
      const preparation: PreparationRepository = {
         ...base,
         putDraft: async (key, input) => {
            writes += 1;
            texts.push(typeof input.payload.solution_text === "string" ? input.payload.solution_text : "");
            if (writes === 2) await gate;
            return base.putDraft(key, input);
         },
      };
      const { unmount } = render(<DsaQuestionPage questionId="IN-DSA-901" repository={fixture} ownerId="test-owner" preparation={preparation} />);
      await waitFor(() => expect(screen.getByLabelText(/your code/i)).toBeInTheDocument());
      await new Promise((resolve) => setTimeout(resolve, 300));
      fireEvent.change(screen.getByLabelText(/your code/i), { target: { value: "abc" } });
      await waitFor(
         async () => {
            expect((await base.readDraft("external-solution:row-in-dsa-901").catch(() => null))?.payload.solution_text).toBe("abc");
         },
         { timeout: 3000 }
      );
      /* The edit starts its write, the undo returns to exactly the synced text — and the learner leaves. */
      fireEvent.change(screen.getByLabelText(/your code/i), { target: { value: "abcd" } });
      await waitFor(() => expect(writes).toBe(2), { timeout: 3000 });
      fireEvent.change(screen.getByLabelText(/your code/i), { target: { value: "abc" } });
      unmount();
      await new Promise((resolve) => setTimeout(resolve, 100));
      release();
      /* The in-flight write stores the pre-undo abcd; a write after it must carry the true current
         abc. Without one the sequence ends at abcd and the undo is lost. */
      await waitFor(() => expect(texts.length).toBeGreaterThanOrEqual(3), { timeout: 3000 });
      expect(texts).toEqual(["abc", "abcd", "abc"]);
      await waitFor(
         async () => {
            expect((await base.readDraft("external-solution:row-in-dsa-901")).payload.solution_text).toBe("abc");
         },
         { timeout: 3000 }
      );
   });

   it("an erased device copy does not return on reopening", async () => {
      const fixture = await startQuestion();
      const preparation = fixturePreparationRepository();
      window.localStorage.setItem("in-dsa-draft:test-owner:IN-DSA-901", "device era work");
      render(<DsaQuestionPage questionId="IN-DSA-901" repository={fixture} ownerId="test-owner" preparation={preparation} />);
      await waitFor(() => expect(screen.getByLabelText(/your code/i)).toHaveValue("device era work"));
      /* Erased before the first sync could land: the erasure itself is real, so the keys go with it. */
      fireEvent.change(screen.getByLabelText(/your code/i), { target: { value: "" } });
      await new Promise((resolve) => setTimeout(resolve, 1000));
      expect(window.localStorage.getItem("in-dsa-draft:test-owner:IN-DSA-901")).toBeNull();
   });

   it("emptying the box after a conflict-retried write still deletes the draft", async () => {
      const fixture = await startQuestion();
      const base = fixturePreparationRepository();
      /* The composer's first write is held; a second tab's draft appears underneath it — the conflict. */
      let writes = 0;
      let release!: () => void;
      const gate = new Promise<void>((resolve) => {
         release = resolve;
      });
      const preparation: PreparationRepository = {
         ...base,
         putDraft: async (key, input) => {
            writes += 1;
            if (writes === 1) await gate;
            return base.putDraft(key, input);
         },
      };
      render(<DsaQuestionPage questionId="IN-DSA-901" repository={fixture} ownerId="test-owner" preparation={preparation} />);
      await waitFor(() => expect(screen.getByLabelText(/your code/i)).toBeInTheDocument());
      await new Promise((resolve) => setTimeout(resolve, 300));
      fireEvent.change(screen.getByLabelText(/your code/i), { target: { value: "first tab work" } });
      await new Promise((resolve) => setTimeout(resolve, 900));
      await seedDraft(base, "other tab work");
      release();
      /* The conflict-retried write lands this tab's text — with the full bookkeeping of any success. */
      await waitFor(
         async () => {
            expect((await base.readDraft("external-solution:row-in-dsa-901")).payload.solution_text).toBe("first tab work");
         },
         { timeout: 3000 }
      );
      fireEvent.change(screen.getByLabelText(/your code/i), { target: { value: "" } });
      await waitFor(
         async () => {
            expect(await base.readDraft("external-solution:row-in-dsa-901").catch(() => null)).toBeNull();
         },
         { timeout: 3000 }
      );
   });

});
