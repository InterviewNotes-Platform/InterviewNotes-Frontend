import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { GENERAL_COMPETENCIES } from "@/lib/behavioral-v2/competencies";
import { createBehavioralClient } from "@/lib/behavioral-v2/client";
import { createFakeBehavioralApi } from "@/lib/behavioral-v2/fake";
import { sampleGraph } from "@/lib/behavioral-v2/fixture";
import type { Graph, QuestionOption } from "@/lib/behavioral-v2/types";
import { BehavioralWorkspace, STORAGE_KEY } from "./BehavioralWorkspace";
import { CheckInView } from "./CheckInView";
import type { GraphActions } from "./useBehavioralGraph";

vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({ auth: { getSession: async () => ({ data: { session: null } }) } }) }));
vi.mock("@/lib/behavioral-v2/voiceWav", async (importOriginal) => {
   const actual = await importOriginal<typeof import("@/lib/behavioral-v2/voiceWav")>();
   return { ...actual, blobToMonoPcmWav: vi.fn(async () => new Uint8Array([82, 73, 70, 70, 1])) };
});


const competencies = [...GENERAL_COMPETENCIES, { framework: "amazon_lp" as const, id: "alp-ownership", label: "Ownership" }];
const questions: QuestionOption[] = [
   { framework: "amazon_lp", competency_id: "alp-ownership", content_id: "lesson.amazon-leadership-principles", question_id: "alp-ownership-01", snapshot: "Tell me about a time you took on something outside your role." },
];

function mount(initial?: Graph, source: "fake" | "api" = "fake", missionsEnabled = false, flags: { jdFitEnabled?: boolean; importEnabled?: boolean; recallEnabled?: boolean; textMockEnabled?: boolean; voiceEnabled?: boolean; checkInEnabled?: boolean; promotionEnabled?: boolean } = {}, wrapFetch?: (base: typeof fetch) => typeof fetch) {
   const api = createFakeBehavioralApi({ initial });
   const testFetch = wrapFetch ? wrapFetch(api.fetch) : api.fetch;
   render(
      <BehavioralWorkspace
         source={source}
         apiUrl="http://fake.local"
         competencies={competencies}
         questions={questions}
         missionsEnabled={missionsEnabled}
         jdFitEnabled={flags.jdFitEnabled ?? false}
         importEnabled={flags.importEnabled ?? false}
         recallEnabled={flags.recallEnabled ?? false}
         textMockEnabled={flags.textMockEnabled ?? false}
         voiceEnabled={flags.voiceEnabled ?? false}
         checkInEnabled={flags.checkInEnabled ?? false}
         promotionEnabled={flags.promotionEnabled ?? false}
         fetch={testFetch}
         getAccessToken={async () => "t"}
      />,
   );
   return api;
}
const click = async (el: HTMLElement) => act(async () => void fireEvent.click(el));
const type = (el: HTMLElement, value: string) => fireEvent.change(el, { target: { value } });
const practiceDraftKeys = () => {
   const keys: string[] = [];
   for (let index = 0; index < window.sessionStorage.length; index += 1) {
      const key = window.sessionStorage.key(index);
      if (key?.startsWith("interviewnotes.behavioral-v2.practice-draft.v1:")) keys.push(key);
   }
   return keys;
};

describe("BehavioralWorkspace (Level 1 slice over the fake)", () => {
   beforeEach(() => {
      window.history.replaceState(null, "", "/");
   });

   it("captures, confirms, edits and rejects facts; nothing suggested counts until confirmed", async () => {
      const api = mount();
      await click(await screen.findByRole("button", { name: "Add an experience" }));
      const form = screen.getByRole("form", { name: "Add an experience" });
      type(within(form).getByLabelText(/^Title/), "Engineer");
      type(within(form).getByLabelText(/^Started/), "2024-02");
      await click(within(form).getByRole("button", { name: "Add to timeline" }));
      expect(await screen.findByRole("heading", { name: "Engineer" })).toBeInTheDocument();

      type(screen.getByLabelText("Add a fact"), "I owned the rollout.");
      await click(screen.getByRole("button", { name: "Add fact" }));
      expect(await screen.findByText("I owned the rollout.")).toBeInTheDocument();
      expect(api.snapshot().claims[0]).toMatchObject({ status: "confirmed", provenance: "manual" });

      fireEvent.click(screen.getByText("Paste notes and split them into facts"));
      type(screen.getByLabelText("Your notes"), "Latency dropped by 40%. We wrote the plan together. The team liked the new process.");
      await click(screen.getByRole("button", { name: "Split into facts" }));
      expect(await screen.findByText(/3 facts added as unconfirmed/)).toBeInTheDocument();
      expect(api.snapshot().claims.filter((c) => c.status === "suggested")).toHaveLength(3);

      const many = Array.from({ length: 14 }, (_, i) => `Sentence number ${i + 1} here.`).join(" ");
      type(screen.getByLabelText("Your notes"), `${many} Ok.`);
      await click(screen.getByRole("button", { name: "Split into facts" }));
      expect(await screen.findByText(/12 facts added as unconfirmed\. Confirm each one above\. 3 pieces were not added/)).toBeInTheDocument();
      expect(screen.getByLabelText("Your notes")).toHaveValue("Sentence number 13 here.\nSentence number 14 here.\nOk.");
      type(screen.getByLabelText("Your notes"), "");

      await click(screen.getByRole("button", { name: "Confirm: Latency dropped by 40%." }));
      expect(api.snapshot().claims.find((c) => c.text.startsWith("Latency"))?.status).toBe("confirmed");

      await click(screen.getByRole("button", { name: "Edit: We wrote the plan together." }));
      type(screen.getByLabelText(/Fact, in your words/), "I wrote the plan.");
      await click(screen.getByRole("button", { name: "Save and confirm" }));
      expect(api.snapshot().claims.find((c) => c.text === "I wrote the plan.")?.status).toBe("confirmed");

      await click(screen.getByRole("button", { name: "Not accurate: The team liked the new process." }));
      expect(api.snapshot().claims.find((c) => c.text.startsWith("The team"))?.status).toBe("rejected");

      await click(screen.getByRole("button", { name: "Correct: I wrote the plan." }));
      type(screen.getByLabelText(/Fact, in your words/), "I wrote the plan in May.");
      await click(screen.getByRole("button", { name: "Save correction" }));
      expect(api.snapshot().claims.find((c) => c.text === "I wrote the plan in May.")).toMatchObject({ status: "confirmed", version: 3 });
      await click(screen.getByRole("button", { name: "Undo last change: I wrote the plan in May." }));
      expect(api.snapshot().claims.find((c) => c.text === "I wrote the plan.")).toMatchObject({ status: "confirmed", version: 4 });
   });

   it("creates a P7 story from an experience, links evidence, accepts a mapping and links a question; readiness updates", async () => {
      const api = mount(sampleGraph());
      await click(await screen.findByRole("tab", { name: "Evidence Grid" }));
      expect(screen.getByText(/1 thin · 13 gaps/)).toBeInTheDocument();

      await click(screen.getByRole("tab", { name: /Timeline/ }));
      const card = screen.getByRole("listitem", { name: "Sample: Queue migration" });
      await click(within(card).getByRole("button", { name: "Start a story from this experience" }));
      const form = screen.getByRole("form", { name: "New story" });
      expect(within(form).getByLabelText("From experience")).toHaveValue("exp-sample-migration");
      type(within(form).getByLabelText(/^Title/), "Second migration story");
      await click(within(form).getByRole("button", { name: "Create story" }));
      const story = api.snapshot().stories.find((s) => s.title === "Second migration story");
      expect(story).toMatchObject({ framework: "star", answer_ids: [] });

      const article = await screen.findByRole("article", { name: "Second migration story" });
      const deleteStory = within(article).getByRole("button", { name: "Delete story" });
      deleteStory.focus();
      await click(deleteStory);
      const keepStory = within(article).getByRole("button", { name: "Keep" });
      keepStory.focus();
      await click(keepStory);
      await vi.waitFor(() => expect(within(article).getByRole("button", { name: "Delete story" })).toHaveFocus());

      type(within(article).getByLabelText("Link a fact"), "clm-s2");
      await click(within(article).getByRole("button", { name: "Link fact" }));
      expect(await within(article).findByText("Grounded", { selector: "[data-slot=badge]" })).toBeInTheDocument();

      type(within(article).getByLabelText("Competency"), "ownership");
      await click(within(article).getByRole("button", { name: "Map" }));
      expect(api.snapshot().mappings.find((m) => m.story_id === story?.id)).toMatchObject({ competency_id: "ownership", accepted: true, origin: "user" });

      type(within(article).getByLabelText("Framework"), "amazon_lp");
      type(within(article).getByLabelText("Competency"), "alp-ownership");
      await click(within(article).getByRole("button", { name: "Map" }));
      type(within(article).getByLabelText("Link a question"), "lesson.amazon-leadership-principles#alp-ownership-01");
      await click(within(article).getByRole("button", { name: "Link question" }));
      expect(api.snapshot().story_questions[0]).toMatchObject({ question_id: "alp-ownership-01", question_snapshot: "Tell me about a time you took on something outside your role." });

      await click(screen.getByRole("tab", { name: "Evidence Grid" }));
      expect(screen.getByText(/1 covered · 0 thin · 13 gaps/)).toBeInTheDocument();

      await click(screen.getByRole("tab", { name: "Story map" }));
      const selectedArticle = await screen.findByRole("article", { name: "Second migration story" });
      await click(within(selectedArticle).getByRole("button", { name: "Delete story" }));
      await click(within(selectedArticle).getByRole("button", { name: "Delete story" }));
      await vi.waitFor(() => expect(screen.getByRole("heading", { name: "Stories" })).toHaveFocus());
   });

   it("keeps keyboard focus in Story map when clearing a competency filter", async () => {
      mount(sampleGraph());
      await click(await screen.findByRole("tab", { name: "Evidence Grid" }));
      await click(screen.getByRole("button", { name: "Find stories for Navigating ambiguity" }));
      expect(await screen.findByText("No story is mapped here yet.")).toBeInTheDocument();

      await click(screen.getByRole("button", { name: "Show all" }));

      expect(screen.queryByText("No story is mapped here yet.")).not.toBeInTheDocument();
      await vi.waitFor(() => expect(screen.getByRole("heading", { name: "Stories" })).toHaveFocus());
   });

   it("returns focus when cancelling inline story creation or AI drafting", async () => {
      mount(sampleGraph());
      await click(await screen.findByRole("tab", { name: "Story map" }));

      await click(await screen.findByRole("button", { name: "New story" }));
      expect(screen.getByRole("form", { name: "New story" })).toBeInTheDocument();
      await click(screen.getByRole("button", { name: "Cancel" }));
      await vi.waitFor(() => expect(screen.getByRole("button", { name: "New story" })).toHaveFocus());

      await click(screen.getByRole("button", { name: "Draft with AI" }));
      expect(await screen.findByRole("heading", { name: "Draft a story with AI" })).toBeInTheDocument();
      fireEvent.click(screen.getAllByRole("checkbox")[0]);
      const preview = screen.getByRole("button", { name: "Preview draft" });
      preview.focus();
      await click(preview);
      const discardDraft = await screen.findByRole("button", { name: "Discard draft" });
      discardDraft.focus();
      await click(discardDraft);
      await vi.waitFor(() => expect(screen.getByRole("button", { name: "Preview draft" })).toHaveFocus());

      const firstFact = screen.getAllByRole("checkbox")[0];
      await click(preview);
      const discardWithoutPickedFacts = await screen.findByRole("button", { name: "Discard draft" });
      fireEvent.click(firstFact);
      discardWithoutPickedFacts.focus();
      await click(discardWithoutPickedFacts);
      await vi.waitFor(() => expect(firstFact).toHaveFocus());

      await click(screen.getByRole("button", { name: "Cancel" }));
      await vi.waitFor(() => expect(screen.getByRole("button", { name: "Draft with AI" })).toHaveFocus());
   });

   it("returns focus when cancelling Timeline add, edit and delete-confirmation controls", async () => {
      mount(sampleGraph());
      await click(await screen.findByRole("tab", { name: /Timeline/ }));

      const add = await screen.findByRole("button", { name: "Add an experience" });
      add.focus();
      await click(add);
      const addForm = screen.getByRole("form", { name: "Add an experience" });
      const cancelAdd = within(addForm).getByRole("button", { name: "Cancel" });
      cancelAdd.focus();
      await click(cancelAdd);
      await vi.waitFor(() => expect(screen.getByRole("button", { name: "Add an experience" })).toHaveFocus());

      const card = screen.getByRole("listitem", { name: "Sample: Queue migration" });
      const edit = within(card).getByRole("button", { name: "Edit details" });
      edit.focus();
      await click(edit);
      const editForm = within(card).getByRole("form", { name: "Edit Sample: Queue migration" });
      const cancelEdit = within(editForm).getByRole("button", { name: "Cancel" });
      cancelEdit.focus();
      await click(cancelEdit);
      await vi.waitFor(() => expect(within(card).getByRole("button", { name: "Edit details" })).toHaveFocus());

      const deleteExperience = within(card).getByRole("button", { name: "Delete experience" });
      deleteExperience.focus();
      await click(deleteExperience);
      const keep = within(card).getByRole("button", { name: "Keep" });
      keep.focus();
      await click(keep);
      await vi.waitFor(() => expect(within(card).getByRole("button", { name: "Delete experience" })).toHaveFocus());

      await click(within(card).getByRole("button", { name: "Delete experience" }));
      await click(within(card).getByRole("button", { name: "Delete" }));
      await vi.waitFor(() => expect(screen.getByRole("listitem", { name: "Sample: Backend engineer, payments platform" })).toHaveFocus());
   });

   it("keeps focus on the visible add form when deleting the final experience", async () => {
      const base = sampleGraph();
      mount({ ...base, experiences: [base.experiences[1]], claims: [], stories: [], story_experiences: [], story_claims: [], mappings: [], story_questions: [], missions: [] });
      await click(await screen.findByRole("tab", { name: /Timeline/ }));
      await click(screen.getByRole("button", { name: "Add an experience" }));
      expect(screen.getByRole("form", { name: "Add an experience" })).toBeInTheDocument();

      // Let the form-open focus settle first: a real user cannot open the form and click delete within
      // the two-frame focus window, and browsers move focus on click in a way jsdom does not model.
      await vi.waitFor(() => expect(screen.getByRole("form", { name: "Add an experience" }).querySelector("input")).toHaveFocus());

      const card = screen.getByRole("listitem", { name: "Sample: Queue migration" });
      const deleteLauncher = within(card).getByRole("button", { name: "Delete experience" });
      deleteLauncher.focus();
      await click(deleteLauncher);
      const confirm = within(card).getByRole("button", { name: "Delete" });
      confirm.focus();
      await click(confirm);

      await vi.waitFor(() => expect(screen.getByRole("form", { name: "Add an experience" })).toHaveFocus());
   });

   it("returns focus to a fact when cancelling its correction", async () => {
      mount(sampleGraph());
      await click(await screen.findByRole("tab", { name: /Timeline/ }));

      const correct = screen.getByRole("button", { name: "Correct: I owned the cut-over plan and ran the dual-write rollout." });
      correct.focus();
      await click(correct);
      const cancel = screen.getByRole("button", { name: "Cancel" });
      cancel.focus();
      await click(cancel);

      await vi.waitFor(() => expect(screen.getByRole("button", { name: "Correct: I owned the cut-over plan and ran the dual-write rollout." })).toHaveFocus());
   });

   it("returns focus when discarding AI capture suggestions", async () => {
      mount(sampleGraph());
      const facts = await screen.findByRole("region", { name: "Facts for Sample: Backend engineer, payments platform" });
      fireEvent.click(within(facts).getByText("Paste notes and split them into facts"));
      type(within(facts).getByLabelText("Your notes"), "I owned the migration plan. Checkout latency dropped by 40 percent.");

      const suggest = within(facts).getByRole("button", { name: "Suggest facts with AI" });
      suggest.focus();
      await click(suggest);
      const suggestions = await screen.findByRole("region", { name: /AI suggestions from your notes/ });
      const discard = within(suggestions).getByRole("button", { name: "Discard suggestions" });
      discard.focus();
      await click(discard);

      await vi.waitFor(() => expect(within(facts).getByRole("button", { name: "Suggest facts with AI" })).toHaveFocus());

      await click(within(facts).getByRole("button", { name: "Suggest facts with AI" }));
      expect(await screen.findByRole("region", { name: /AI suggestions from your notes/ })).toBeInTheDocument();
      type(within(facts).getByLabelText("Your notes"), "");
      const discardEmptyNotes = within(screen.getByRole("region", { name: /AI suggestions from your notes/ })).getByRole("button", { name: "Discard suggestions" });
      discardEmptyNotes.focus();
      await click(discardEmptyNotes);
      await vi.waitFor(() => expect(within(facts).getByLabelText("Your notes")).toHaveFocus());
   });

   it("opens a counting Evidence Grid cell, corrects a pinned fact, and excludes it until reviewed", async () => {
      const api = mount(sampleGraph());
      const grid = await screen.findByRole("tab", { name: /Evidence Grid/ });
      const reviewCell = () => screen.getByRole("button", { name: /Review Sample: Migrating checkout.* for Ownership/ });
      await click(grid);
      expect(within(screen.getByRole("table")).getByText("Counts")).toBeInTheDocument();
      expect(within(screen.getByRole("table")).getByText("Mapping pending")).toBeInTheDocument();
      await click(reviewCell());
      const detail = () => screen.getByRole("region", { name: "Cell evidence" });
      expect(within(detail()).getByText(/Counts: accepted mapping/)).toBeInTheDocument();
      await vi.waitFor(() => expect(detail()).toHaveFocus());
      await click(within(detail()).getByRole("button", { name: "Back to cell" }));
      expect(reviewCell()).toHaveFocus();
      await click(within(detail()).getByRole("button", { name: "Open story evidence" }));
      const evidence = screen.getByRole("region", { name: "Evidence" });
      await click(within(evidence).getByRole("button", { name: /Correct: Checkout p99/ }));
      expect(within(evidence).getByText(/All stories that use this fact will need review/)).toBeInTheDocument();
      type(within(evidence).getByLabelText(/Fact, in your words/), "Checkout p99 latency dropped from 900 ms to 320 ms.");
      await click(within(evidence).getByRole("button", { name: "Save correction" }));
      expect(within(evidence).getByText(/Pinned v1 · current v2/)).toBeInTheDocument();
      expect(api.snapshot().story_claims.find((claim) => claim.claim_id === "clm-s2")?.claim_version).toBe(1);
      await click(screen.getByRole("tab", { name: "Room" }));
      expect(screen.getByText(/0 current, grounded stories; 1 needs review/)).toBeInTheDocument();
      await click(grid);
      expect(within(screen.getByRole("table")).queryByText("Counts")).not.toBeInTheDocument();
      expect(screen.getByRole("columnheader", { name: /Migrating checkout.*Needs review/ })).toBeInTheDocument();
      expect(screen.getByRole("columnheader", { name: /Confidential evidence/ })).toBeInTheDocument();
      await click(reviewCell());
      expect(within(detail()).getByText("Review the corrected fact versions.")).toBeInTheDocument();
      await click(within(detail()).getByRole("button", { name: "Open story evidence" }));
      await click(screen.getByRole("button", { name: "Mark reviewed" }));
      await click(grid);
      expect(within(screen.getByRole("table")).getByText("Counts")).toBeInTheDocument();
   });

   it("accepts a suggested mapping only on click, and hides confidential facts from the prep sheet by default", async () => {
      const api = mount(sampleGraph());
      await click(await screen.findByRole("tab", { name: /Story map/ }));
      await click(screen.getByRole("button", { name: /Sample: Migrating checkout/ }));
      expect(api.snapshot().mappings.find((m) => m.competency_id === "technical-judgment")?.accepted).toBe(false);
      await click(screen.getByRole("button", { name: "Accept mapping: Technical judgment and trade-offs" }));
      expect(api.snapshot().mappings.find((m) => m.competency_id === "technical-judgment")?.accepted).toBe(true);

      // Make the confidential vendor story grounded and mapped, then check the sheet.
      await click(screen.getByRole("button", { name: /Sample: Fraud vendor/ }));
      const article = screen.getByRole("article", { name: "Sample: Fraud vendor negotiation" });
      expect(within(article).getByText(/Confidential · hidden from prep/)).toBeInTheDocument();
      expect(within(within(article).getByLabelText("Link a fact")).queryByRole("option", { name: /Reduced on-call pages/ })).toBeNull();
      await click(screen.getByRole("tab", { name: /Timeline/ }));
      await click(screen.getByRole("button", { name: "Confirm: Reduced on-call pages for the ledger service." }));
      await click(screen.getByRole("tab", { name: /Story map/ }));
      await click(screen.getByRole("button", { name: /Sample: Fraud vendor/ }));
      type(within(screen.getByRole("article", { name: "Sample: Fraud vendor negotiation" })).getByLabelText("Link a fact"), "clm-s4");
      await click(within(screen.getByRole("article", { name: "Sample: Fraud vendor negotiation" })).getByRole("button", { name: "Link fact" }));
      const vendor = screen.getByRole("article", { name: "Sample: Fraud vendor negotiation" });
      type(within(vendor).getByLabelText("Competency"), "ownership");
      await click(within(vendor).getByRole("button", { name: "Map" }));

      await click(screen.getByRole("tab", { name: "Evidence Grid" }));
      const sheet = screen.getByRole("region", { name: "Prep sheet" });
      expect(within(sheet).queryByText(/Negotiated the vendor contract/)).toBeNull();
      expect(within(sheet).getByText("1 confidential fact hidden")).toBeInTheDocument();
      fireEvent.click(within(sheet).getByLabelText("Include confidential facts"));
      expect(within(sheet).getByText(/Negotiated the vendor contract/)).toBeInTheDocument();
   });

   it("explains why undo is refused while a story pins the confirmed fact", async () => {
      const api = mount(sampleGraph());
      await click(await screen.findByRole("tab", { name: /Timeline/ }));
      await click(screen.getByRole("button", { name: "Confirm: Reduced on-call pages for the ledger service." }));
      await click(screen.getByRole("tab", { name: /Story map/ }));
      await click(screen.getByRole("button", { name: /Sample: Fraud vendor/ }));
      type(within(screen.getByRole("article", { name: "Sample: Fraud vendor negotiation" })).getByLabelText("Link a fact"), "clm-s4");
      await click(within(screen.getByRole("article", { name: "Sample: Fraud vendor negotiation" })).getByRole("button", { name: "Link fact" }));
      await click(screen.getByRole("tab", { name: /Timeline/ }));
      await click(screen.getByRole("button", { name: "Undo last change: Reduced on-call pages for the ledger service." }));
      expect(screen.getByText(/Can't undo: a story uses this fact/)).toBeInTheDocument();
      expect(api.snapshot().claims.find((c) => c.id === "clm-s4")?.status).toBe("confirmed");
   });

   it("links evidence from another experience and can detach that experience once no fact from it is linked", async () => {
      const api = mount(sampleGraph());
      await click(await screen.findByRole("tab", { name: /Story map/ }));
      await click(screen.getByRole("button", { name: /Sample: Fraud vendor/ }));
      const story = () => screen.getByRole("article", { name: "Sample: Fraud vendor negotiation" });
      type(within(story()).getByLabelText("Link a fact"), "clm-s1");
      await click(within(story()).getByRole("button", { name: "Link fact" }));
      const links = () => api.snapshot().story_experiences.filter((l) => l.story_id === "sty-sample-vendor").map((l) => l.experience_id);
      expect(links()).toContain("exp-sample-migration");
      expect(within(story()).queryByRole("button", { name: "Detach experience: Sample: Queue migration" })).toBeNull();

      await click(within(story()).getByRole("button", { name: /Unlink: I owned the cut-over plan/ }));
      await click(within(story()).getByRole("button", { name: "Detach experience: Sample: Queue migration" }));
      expect(links()).toEqual(["exp-sample-platform"]);
   });


   it("keeps rows saved before company plans existed", async () => {
      window.localStorage.clear();
      const legacy: Partial<Graph> = sampleGraph();
      delete legacy.missions;
      legacy.experiences![0].title = "Saved before company plans";
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(legacy));

      render(<BehavioralWorkspace source="fake" apiUrl={null} competencies={competencies} questions={questions} />);

      expect(await screen.findByText("Saved before company plans")).toBeInTheDocument();
      window.localStorage.clear();
   });

   it("keeps company plans behind their own flag", async () => {
      mount(sampleGraph());
      await screen.findByRole("tab", { name: /Timeline/ });
      expect(screen.queryByRole("tab", { name: /Company plans/ })).toBeNull();
   });

   it("creates, edits and deletes a company plan with target date, framework and competencies", async () => {
      const api = mount(undefined, "fake", true);
      await click(await screen.findByRole("tab", { name: /Company plans/ }));
      expect(screen.getByText("No company plans yet")).toBeInTheDocument();

      const addPlan = screen.getByRole("button", { name: "Add a company plan" });
      addPlan.focus();
      await click(addPlan);
      const cancelAdd = within(screen.getByRole("form", { name: "Add a company plan" })).getByRole("button", { name: "Cancel" });
      cancelAdd.focus();
      await click(cancelAdd);
      await vi.waitFor(() => expect(screen.getByRole("button", { name: "Add a company plan" })).toHaveFocus());

      await click(screen.getByRole("button", { name: "Add a company plan" }));
      const form = screen.getByRole("form", { name: "Add a company plan" });
      type(within(form).getByLabelText(/^Company/), "Acme Robotics");
      type(within(form).getByLabelText(/^Role/), "Senior backend engineer");
      type(within(form).getByLabelText("Interview date"), "2027-01-15");
      await click(within(form).getByLabelText("Ownership and accountability"));
      await click(within(form).getByLabelText("Collaboration across teams and disciplines"));
      await click(within(form).getByRole("button", { name: "Add company plan" }));

      expect(await screen.findByRole("heading", { name: "Acme Robotics" })).toBeInTheDocument();
      expect(screen.getByText("Jan 15, 2027")).toBeInTheDocument();
      expect(screen.getByText(/0 covered · 0 thin · 2 gaps/)).toBeInTheDocument();
      expect(screen.getAllByText("Capture a story")).toHaveLength(2);
      const mission = api.snapshot().missions.find((m) => m.company === "Acme Robotics");
      expect(mission).toMatchObject({ role: "Senior backend engineer", framework: "general", status: "active", version: 1 });

      const editLauncher = screen.getByRole("button", { name: "Edit" });
      editLauncher.focus();
      await click(editLauncher);
      const cancelEdit = within(screen.getByRole("form", { name: "Edit Acme Robotics" })).getByRole("button", { name: "Cancel" });
      cancelEdit.focus();
      await click(cancelEdit);
      await vi.waitFor(() => expect(screen.getByRole("button", { name: "Edit" })).toHaveFocus());

      await click(screen.getByRole("button", { name: "Edit" }));
      const edit = screen.getByRole("form", { name: "Edit Acme Robotics" });
      type(within(edit).getByLabelText(/^Role/), "Staff backend engineer");
      fireEvent.change(within(edit).getByLabelText("Status"), { target: { value: "done" } });
      await click(within(edit).getByRole("button", { name: "Save company plan" }));
      expect(await screen.findByText("Staff backend engineer")).toBeInTheDocument();
      expect(api.snapshot().missions.find((m) => m.id === mission?.id)).toMatchObject({ role: "Staff backend engineer", status: "done", version: 2 });

      const deletePlan = screen.getByRole("button", { name: "Delete" });
      deletePlan.focus();
      await click(deletePlan);
      const keepPlan = screen.getByRole("button", { name: "Keep plan" });
      keepPlan.focus();
      await click(keepPlan);
      await vi.waitFor(() => expect(screen.getByRole("button", { name: "Delete" })).toHaveFocus());

      await click(screen.getByRole("button", { name: "Delete" }));
      await click(screen.getByRole("button", { name: "Confirm delete" }));
      expect(await screen.findByText("No company plans yet")).toBeInTheDocument();
      expect(api.snapshot().missions.some((m) => m.id === mission?.id)).toBe(false);
      await vi.waitFor(() => expect(screen.getByRole("button", { name: "Add a company plan" })).toHaveFocus());
   });

   it("does not silently overwrite a newer company plan after a version conflict", async () => {
      const initial = sampleGraph();
      const api = mount(initial, "fake", true);
      const mission = initial.missions[0];
      await click(await screen.findByRole("tab", { name: /Company plans/ }));
      await click(screen.getByRole("button", { name: /Sample Co \(synthetic\)/ }));
      await click(screen.getByRole("button", { name: "Edit" }));
      const edit = screen.getByRole("form", { name: "Edit Sample Co (synthetic)" });
      type(within(edit).getByLabelText(/^Role/), "My conflicting edit");

      const direct = createBehavioralClient({ baseUrl: "http://fake.local", getAccessToken: async () => "t", fetch: api.fetch });
      expect((await direct.updateMission(mission.id, { expected_version: mission.version, role: "Externally saved role" })).status).toBe("ok");

      await click(within(edit).getByRole("button", { name: "Save company plan" }));
      expect(await screen.findByText(/Another change to this company plan was saved/)).toBeInTheDocument();
      expect(api.snapshot().missions.find((m) => m.id === mission.id)?.role).toBe("Externally saved role");

      await click(within(edit).getByRole("button", { name: "Save company plan" }));
      expect(api.snapshot().missions.find((m) => m.id === mission.id)?.role).toBe("Externally saved role");

      await click(screen.getByRole("button", { name: "Keep my edits and use the latest version" }));
      await click(within(edit).getByRole("button", { name: "Save company plan" }));
      expect(api.snapshot().missions.find((m) => m.id === mission.id)?.role).toBe("My conflicting edit");
   });

   it("shows mission readiness, next steps and the mission-linked prep sheet with confidential facts hidden by default", async () => {
      const initial = sampleGraph();
      const result = initial.claims.find((c) => c.id === "clm-s4")!;
      result.status = "confirmed";
      result.confirmed_at = "2026-01-05T10:00:00.000Z";
      initial.story_claims.push({ story_id: "sty-sample-vendor", claim_id: "clm-s4", claim_version: 1, position: 1 });
      initial.mappings.push({ story_id: "sty-sample-vendor", framework: "general", competency_id: "collaboration", strength: "supporting", origin: "user", accepted: true });
      mount(initial, "fake", true);

      await click(await screen.findByRole("tab", { name: /Company plans/ }));
      await click(screen.getByRole("button", { name: /Sample Co \(synthetic\)/ }));
      expect(await screen.findByRole("heading", { name: "Sample Co (synthetic)" })).toBeInTheDocument();
      expect(screen.getByText(/0 covered · 2 thin · 0 gaps/)).toBeInTheDocument();

      const readinessPanel = screen.getByRole("region", { name: "Readiness by competency" });
      expect(within(readinessPanel).getByText("Ownership and accountability")).toBeInTheDocument();
      expect(within(readinessPanel).getByText("Collaboration across teams and disciplines")).toBeInTheDocument();
      expect(screen.getAllByText("Strengthen this story")).toHaveLength(2);

      const sheet = screen.getByRole("region", { name: "Mission-linked prep sheet" });
      expect(within(sheet).getByText(/Reduced on-call pages/)).toBeInTheDocument();
      expect(within(sheet).queryByText(/Negotiated the vendor contract/)).toBeNull();
      expect(within(sheet).getByText(/1 confidential fact is omitted/)).toBeInTheDocument();
      await click(within(sheet).getByLabelText("Include confidential facts"));
      expect(await screen.findByText(/Negotiated the vendor contract/)).toBeInTheDocument();
   });

   it("moves between views with arrow keys and keeps one tab in the tab order", async () => {
      mount(sampleGraph());
      const timeline = await screen.findByRole("tab", { name: /Timeline/ });
      expect(timeline).toHaveAttribute("aria-selected", "true");
      timeline.focus();
      fireEvent.keyDown(timeline, { key: "ArrowRight" });
      const map = screen.getByRole("tab", { name: /Story map/ });
      expect(map).toHaveAttribute("aria-selected", "true");
      expect(map).toHaveFocus();
      expect(screen.getAllByRole("tab").filter((t) => t.tabIndex === 0)).toEqual([map]);
      fireEvent.keyDown(map, { key: "Home" });
      expect(screen.getByRole("tab", { name: "Room" })).toHaveFocus();
      expect(window.location.search).toBe("?view=room");
   });

   it("asks before a debrief shortcut discards unsaved fact suggestions", async () => {
      mount(sampleGraph(), "fake", false, { textMockEnabled: true, recallEnabled: true });
      await click(await screen.findByRole("tab", { name: "Room" }));
      await click(screen.getByRole("button", { name: "Start session" }));
      type(await screen.findByLabelText(/^Prompt shown to you/), "Tell me about the migration.");
      type(screen.getByLabelText(/Your answer/), "I owned the migration plan. Checkout latency dropped by 40 percent.");
      await click(screen.getByRole("button", { name: "Add answer" }));
      await click(screen.getByRole("button", { name: "Get feedback" }));
      expect(await screen.findByRole("heading", { name: "Suggested facts" })).toBeInTheDocument();
      expect(screen.getAllByRole("button", { name: "Save as suggestion" }).length).toBeGreaterThan(0);

      const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
      try {
         for (const name of ["Review facts in timeline", "Open recall and rehearsal", "Check Evidence Grid"]) {
            await click(screen.getByRole("button", { name }));
            expect(screen.getByRole("heading", { name: "Suggested facts" })).toBeInTheDocument();
         }
         expect(confirm).toHaveBeenCalledTimes(3);
         expect(confirm).toHaveBeenLastCalledWith(expect.stringMatching(/unsaved fact suggestions/i));

         confirm.mockReturnValue(true);
         await click(screen.getByRole("button", { name: "Check Evidence Grid" }));
         expect(screen.getByRole("tab", { name: "Evidence Grid" })).toHaveAttribute("aria-selected", "true");
         await click(screen.getByRole("tab", { name: "Room" }));
         expect(await screen.findByText("Saved feedback")).toBeInTheDocument();
         expect(screen.getByRole("button", { name: "Feedback up to date" })).toBeDisabled();
         expect(screen.queryByRole("heading", { name: "Suggested facts" })).not.toBeInTheDocument();
         await click(screen.getByRole("button", { name: "Check Evidence Grid" }));
         expect(confirm).toHaveBeenCalledTimes(4);
      } finally {
         confirm.mockRestore();
      }
   });

   it("keeps pending debrief suggestions when Room navigation is cancelled", async () => {
      mount(sampleGraph(), "fake", false, { textMockEnabled: true });
      const room = await screen.findByRole("tab", { name: "Room" });
      await click(room);
      await click(await screen.findByRole("button", { name: "Start session" }));
      type(await screen.findByLabelText(/^Prompt shown to you/), "Tell me about the migration.");
      type(screen.getByLabelText(/Your answer/), "I owned the migration plan.");
      await click(screen.getByRole("button", { name: "Add answer" }));
      await click(screen.getByRole("button", { name: "Get feedback" }));
      expect(await screen.findByRole("button", { name: "Save as suggestion" })).toBeInTheDocument();

      const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
      try {
         const grid = screen.getByRole("tab", { name: "Evidence Grid" });
         await click(screen.getByRole("button", { name: "Open Evidence Grid" }));
         expect(confirm).toHaveBeenCalledTimes(1);
         expect(room).toHaveAttribute("aria-selected", "true");
         await click(grid);
         expect(confirm).toHaveBeenCalledTimes(2);
         room.focus();
         fireEvent.keyDown(room, { key: "ArrowRight" });
         expect(confirm).toHaveBeenCalledTimes(3);
         expect(room).toHaveFocus();
         expect(room).toHaveAttribute("aria-selected", "true");
         expect(screen.getByRole("heading", { name: "Suggested facts" })).toBeInTheDocument();

         confirm.mockReturnValue(true);
         fireEvent.keyDown(room, { key: "ArrowRight" });
         expect(confirm).toHaveBeenCalledTimes(4);
         expect(grid).toHaveAttribute("aria-selected", "true");
         expect(grid).toHaveFocus();
         await click(room);
         expect(await screen.findByText("Saved feedback")).toBeInTheDocument();
         expect(screen.queryByRole("heading", { name: "Suggested facts" })).not.toBeInTheDocument();
      } finally {
         confirm.mockRestore();
      }
   });

   it("warns when debrief suggestions lack a selected target or are saved only to a different one", async () => {
      mount(sampleGraph(), "fake", false, { textMockEnabled: true });
      await click(await screen.findByRole("tab", { name: "Room" }));
      await click(await screen.findByRole("button", { name: "Start session" }));
      type(await screen.findByLabelText(/^Prompt shown to you/), "Tell me about the migration.");
      type(screen.getByLabelText(/Your answer/), "I owned the migration plan.");
      await click(screen.getByRole("button", { name: "Add answer" }));
      await click(screen.getByRole("button", { name: "Get feedback" }));
      const target = await screen.findByLabelText("Experience for saved facts");
      type(target, "exp-sample-migration");
      await click(screen.getByRole("button", { name: "Save as suggestion" }));
      expect(screen.getByRole("button", { name: "Saved" })).toBeDisabled();

      const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
      try {
         type(target, "exp-sample-platform");
         expect(screen.getByRole("button", { name: "Save as suggestion" })).toBeEnabled();
         await click(screen.getByRole("button", { name: "All sessions" }));
         expect(confirm).toHaveBeenCalledTimes(1);
         expect(target).toBeInTheDocument();

         type(target, "");
         expect(screen.getByRole("button", { name: "Save as suggestion" })).toBeDisabled();
         await click(screen.getByRole("button", { name: "All sessions" }));
         expect(confirm).toHaveBeenCalledTimes(2);
         expect(target).toBeInTheDocument();

         type(target, "exp-sample-migration");
         expect(screen.getByRole("button", { name: "Saved" })).toBeDisabled();
         await click(screen.getByRole("button", { name: "All sessions" }));
         expect(confirm).toHaveBeenCalledTimes(2);
         expect(await screen.findByRole("button", { name: "Start session" })).toBeInTheDocument();
      } finally {
         confirm.mockRestore();
      }
   });

   it("practices a text mock, persists debrief feedback and posts a debrief fact only as a suggestion", async () => {
      const api = mount(sampleGraph(), "fake", false, { textMockEnabled: true });
      await click(await screen.findByRole("tab", { name: "Room" }));
      expect(screen.getByText("No mock sessions yet")).toBeInTheDocument();

      await click(screen.getByRole("button", { name: "Start session" }));
      expect(await screen.findByRole("heading", { name: "Text mock session" })).toBeInTheDocument();
      fireEvent.change(screen.getByLabelText("Prompt source"), { target: { value: "lesson.amazon-leadership-principles/alp-ownership-01" } });
      expect(screen.getByLabelText(/^Prompt shown to you/)).toHaveValue("Tell me about a time you took on something outside your role.");
      type(screen.getByLabelText(/^Prompt shown to you/), "Tell me about a time you took on something outside your role. Follow-up?");
      type(screen.getByLabelText(/Your answer/), "When the queue was retired, I owned the migration plan. Checkout latency dropped by 40 percent.");
      await click(screen.getByRole("button", { name: "Add answer" }));
      expect(await screen.findByText(/Checkout latency dropped by 40 percent/)).toBeInTheDocument();
      const direct = createBehavioralClient({ baseUrl: "http://fake.local", getAccessToken: async () => "t", fetch: api.fetch });
      const sessions = await direct.listPracticeSessions();
      expect(sessions.status).toBe("ok");
      if (sessions.status === "ok") expect(sessions.data[0].turns[0]).not.toHaveProperty("content_id");

      await click(screen.getByRole("button", { name: "Get feedback" }));
      expect(await screen.findByText("Generated feedback")).toBeInTheDocument();
      expect(screen.getAllByText(/the answer includes an outcome or measurement/).length).toBeGreaterThan(0);
      expect(await screen.findByText("Saved feedback")).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Save this feedback" })).toBeNull();
      if (sessions.status !== "ok") throw new Error("practice session listing failed");
      const persisted = await direct.getPracticeSession(sessions.data[0].id);
      expect(persisted.status).toBe("ok");
      if (persisted.status !== "ok") throw new Error("practice session read failed");
      expect(persisted.data.debrief?.turns_covered).toBe(1);
      const persistedVersion = persisted.data.version;

      fireEvent.change(screen.getByLabelText("Experience for saved facts"), { target: { value: "exp-sample-migration" } });
      const buttons = screen.getAllByRole("button", { name: "Save as suggestion" });
      await click(buttons[0]);
      expect(api.snapshot().claims.find((claim) => claim.provenance === "debrief")).toMatchObject({ status: "suggested", confirmed_at: null, experience_id: "exp-sample-migration" });
      expect(screen.getByRole("button", { name: "Saved" })).toBeDisabled();

      expect(screen.getByRole("button", { name: "Feedback up to date" })).toBeDisabled();
      expect(screen.getByText(/replaying saved feedback does not recreate them/)).toBeInTheDocument();
      expect(api.snapshot().claims.filter((claim) => claim.provenance === "debrief")).toHaveLength(1);
      const replay = await direct.ai.mockDebrief({ turns: persisted.data.turns, session_id: persisted.data.id });
      expect(replay.status).toBe("ok");
      if (replay.status === "ok") expect(replay.data.suggested_claims).toEqual([]);
      const replayed = await direct.getPracticeSession(sessions.data[0].id);
      expect(replayed.status).toBe("ok");
      if (replayed.status === "ok") expect(replayed.data.version).toBe(persistedVersion);

      const deleteSession = screen.getByRole("button", { name: "Delete…" });
      deleteSession.focus();
      await click(deleteSession);
      const cancelDelete = screen.getByRole("button", { name: "Cancel" });
      cancelDelete.focus();
      await click(cancelDelete);
      await vi.waitFor(() => expect(screen.getByRole("button", { name: "Delete…" })).toHaveFocus());

      await click(screen.getByRole("button", { name: "Delete…" }));
      await click(screen.getByRole("button", { name: "Delete session" }));
      expect(await screen.findByText("No mock sessions yet")).toBeInTheDocument();
      await vi.waitFor(() => expect(screen.getByRole("heading", { name: "Start a mock session" })).toHaveFocus());
   });

   it("restores an unsubmitted text-mock draft after the workspace unmounts", async () => {
      const api = createFakeBehavioralApi({ initial: sampleGraph() });
      const renderWorkspace = () =>
         render(
            <BehavioralWorkspace
               source="fake"
               apiUrl="http://fake.local"
               competencies={competencies}
               questions={questions}
               textMockEnabled
               fetch={api.fetch}
               getAccessToken={async () => "t"}
            />,
         );

      const first = renderWorkspace();
      await click(await screen.findByRole("tab", { name: "Room" }));
      await click(screen.getByRole("button", { name: "Start session" }));
      expect(await screen.findByRole("heading", { name: "Text mock session" })).toBeInTheDocument();
      type(screen.getByLabelText(/^Prompt shown to you/), "Draft prompt");
      type(screen.getByLabelText(/Your answer/), "Draft answer.");
      const direct = createBehavioralClient({ baseUrl: "http://fake.local", getAccessToken: async () => "t", fetch: api.fetch });
      const sessions = await direct.listPracticeSessions();
      if (sessions.status !== "ok") throw new Error("practice session listing failed");
      const sessionId = sessions.data[0].id;
      const draftKey = `interviewnotes.behavioral-v2.practice-draft.v1:${sessionId}:0`;
      await vi.waitFor(() => expect(window.sessionStorage.getItem(draftKey)).toContain("Draft answer."));
      first.unmount();

      const second = renderWorkspace();
      await click(await screen.findByRole("tab", { name: "Room" }));
      expect(await screen.findByLabelText(/^Prompt shown to you/)).toHaveValue("Draft prompt");
      expect(screen.getByLabelText(/Your answer/)).toHaveValue("Draft answer.");

      await click(screen.getByRole("button", { name: "Add answer" }));
      expect(await screen.findByText("Draft answer.")).toBeInTheDocument();
      expect(screen.getByLabelText(/^Prompt shown to you/)).toHaveValue("");
      expect(screen.getByLabelText(/Your answer/)).toHaveValue("");
      expect(window.sessionStorage.getItem(draftKey)).toBeNull();
      second.unmount();
   });

   it("resumes a text mock from its URL, restores an unsubmitted draft on refresh, and uses the server transcript after closure", async () => {
      const api = createFakeBehavioralApi({ initial: sampleGraph() });
      const direct = createBehavioralClient({ baseUrl: "http://fake.local", getAccessToken: async () => "t", fetch: api.fetch });
      const created = await direct.createPracticeSession({ mission_id: null, mode: "text", turns: [] });
      if (created.status !== "ok") throw new Error("practice session creation failed");
      const sessionId = created.data.id;
      window.history.replaceState(null, "", `/prepare/behavioral?view=practice&practice_session=${sessionId}`);
      const renderWorkspace = () =>
         render(
            <BehavioralWorkspace
               source="fake"
               apiUrl="http://fake.local"
               competencies={competencies}
               questions={questions}
               textMockEnabled
               initialView="room"
               initialPracticeSessionId={sessionId}
               fetch={api.fetch}
               getAccessToken={async () => "t"}
            />,
         );

      const first = renderWorkspace();
      expect(await screen.findByRole("heading", { name: "Text mock session" })).toBeInTheDocument();
      expect(new URLSearchParams(window.location.search).get("practice_session")).toBe(sessionId);
      type(screen.getByLabelText(/^Prompt shown to you/), "Draft prompt");
      type(screen.getByLabelText(/Your answer/), "Draft answer.");
      const draftKey = `interviewnotes.behavioral-v2.practice-draft.v1:${sessionId}:0`;
      await vi.waitFor(() => expect(window.sessionStorage.getItem(draftKey)).toContain("Draft answer."));
      first.unmount();

      const second = renderWorkspace();
      expect(await screen.findByLabelText(/^Prompt shown to you/)).toHaveValue("Draft prompt");
      expect(screen.getByLabelText(/Your answer/)).toHaveValue("Draft answer.");

      await click(screen.getByRole("button", { name: "Add answer" }));
      expect(await screen.findByText("Draft answer.")).toBeInTheDocument();
      second.unmount();
      window.sessionStorage.clear();

      const third = renderWorkspace();
      expect(await screen.findByText("Draft answer.")).toBeInTheDocument();
      expect(screen.getByLabelText(/^Prompt shown to you/)).toHaveValue("");
      expect(screen.getByLabelText(/Your answer/)).toHaveValue("");
      third.unmount();
   });

   it("keeps the currently selected mock rather than the original link when practice remounts", async () => {
      const api = createFakeBehavioralApi({ initial: sampleGraph() });
      const direct = createBehavioralClient({ baseUrl: "http://fake.local", getAccessToken: async () => "t", fetch: api.fetch });
      const firstSession = await direct.createPracticeSession({ mission_id: null, mode: "text", turns: [] });
      const secondSession = await direct.createPracticeSession({
         mission_id: null,
         mode: "text",
         turns: [{ prompt_snapshot: "Second prompt", transcript: "Second transcript" }],
      });
      if (firstSession.status !== "ok" || secondSession.status !== "ok") throw new Error("practice session creation failed");
      window.history.replaceState(null, "", `/prepare/behavioral?view=practice&practice_session=${firstSession.data.id}`);
      render(
         <BehavioralWorkspace
            source="fake"
            apiUrl="http://fake.local"
            competencies={competencies}
            questions={questions}
            textMockEnabled
            initialView="room"
            initialPracticeSessionId={firstSession.data.id}
            fetch={api.fetch}
            getAccessToken={async () => "t"}
         />,
      );

      expect(await screen.findByRole("heading", { name: "Text mock session" })).toBeInTheDocument();
      await click(screen.getByRole("button", { name: "All sessions" }));
      await click((await screen.findAllByRole("button", { name: /Resume/ }))[0]);
      expect(new URLSearchParams(window.location.search).get("practice_session")).toBe(secondSession.data.id);
      expect(await screen.findByText("Second transcript")).toBeInTheDocument();

      await click(screen.getByRole("tab", { name: /Timeline/ }));
      await click(screen.getByRole("tab", { name: "Room" }));
      expect(await screen.findByText("Second transcript")).toBeInTheDocument();
      expect(new URLSearchParams(window.location.search).get("practice_session")).toBe(secondSession.data.id);

      await click(screen.getByRole("button", { name: "All sessions" }));
      await click(screen.getByRole("tab", { name: /Timeline/ }));
      await click(screen.getByRole("tab", { name: "Room" }));
      expect(await screen.findByRole("list", { name: "Text mock sessions" })).toBeInTheDocument();
      expect(screen.queryByText("Second transcript")).toBeNull();
   });


   it("does not recreate a deleted or unknown practice session from its URL", async () => {
      const api = createFakeBehavioralApi({ initial: sampleGraph() });
      window.history.replaceState(null, "", "/prepare/behavioral?view=practice&practice_session=00000000-0000-4000-8000-000000000000");
      render(
         <BehavioralWorkspace
            source="fake"
            apiUrl="http://fake.local"
            competencies={competencies}
            questions={questions}
            textMockEnabled
            initialView="room"
            initialPracticeSessionId="00000000-0000-4000-8000-000000000000"
            fetch={api.fetch}
            getAccessToken={async () => "t"}
         />,
      );

      expect(await screen.findByText("No mock sessions yet")).toBeInTheDocument();
      await vi.waitFor(() => expect(new URLSearchParams(window.location.search).get("practice_session")).toBeNull());
      const direct = createBehavioralClient({ baseUrl: "http://fake.local", getAccessToken: async () => "t", fetch: api.fetch });
      const listed = await direct.listPracticeSessions();
      expect(listed.status).toBe("ok");
      if (listed.status === "ok") expect(listed.data).toHaveLength(0);
   });

   it("does not duplicate an answer when its save response is lost and the learner retries", async () => {
      const api = createFakeBehavioralApi({ initial: sampleGraph() });
      let dropped = false;
      const droppingFetch: typeof fetch = async (input, init) => {
         const response = await api.fetch(input, init);
         if (!dropped && init?.method === "PATCH" && String(input).includes("/practice-sessions/")) {
            dropped = true;
            throw new TypeError("response lost");
         }
         return response;
      };
      render(
         <BehavioralWorkspace
            source="fake"
            apiUrl="http://fake.local"
            competencies={competencies}
            questions={questions}
            textMockEnabled
            initialView="room"
            fetch={droppingFetch}
            getAccessToken={async () => "t"}
         />,
      );

      await click(await screen.findByRole("button", { name: "Start session" }));
      type(screen.getByLabelText(/^Prompt shown to you/), "Lost response prompt");
      type(screen.getByLabelText(/Your answer/), "Answer saved by the first attempt.");
      await click(screen.getByRole("button", { name: "Add answer" }));
      await vi.waitFor(() => expect(dropped).toBe(true));
      await vi.waitFor(() => expect(screen.getByRole("button", { name: "Add answer" })).toBeEnabled());

      await click(screen.getByRole("button", { name: "Add answer" }));
      expect(await screen.findByText("Answer saved by the first attempt.")).toBeInTheDocument();
      expect(screen.getByLabelText(/^Prompt shown to you/)).toHaveValue("");
      expect(screen.getByLabelText(/Your answer/)).toHaveValue("");

      const direct = createBehavioralClient({ baseUrl: "http://fake.local", getAccessToken: async () => "t", fetch: api.fetch });
      const listed = await direct.listPracticeSessions();
      expect(listed.status).toBe("ok");
      if (listed.status !== "ok") throw new Error("practice session listing failed");
      expect(listed.data[0].turns).toHaveLength(1);
      expect(listed.data[0].turns[0]).toMatchObject({ prompt_snapshot: "Lost response prompt", transcript: "Answer saved by the first attempt." });
   });

   it("does not read or write answer drafts for voice-mode sessions", async () => {
      window.sessionStorage.clear();
      const api = createFakeBehavioralApi({ initial: sampleGraph() });
      const renderWorkspace = () =>
         render(
            <BehavioralWorkspace
               source="fake"
               apiUrl="http://fake.local"
               competencies={competencies}
               questions={questions}
               textMockEnabled
               voiceEnabled
               fetch={api.fetch}
               getAccessToken={async () => "t"}
            />,
         );

      const first = renderWorkspace();
      await click(await screen.findByRole("tab", { name: "Room" }));
      fireEvent.change(screen.getByLabelText("Answer mode"), { target: { value: "voice" } });
      await click(screen.getByRole("button", { name: "Start session" }));
      expect(await screen.findByRole("heading", { name: "Voice mock session" })).toBeInTheDocument();
      type(screen.getByLabelText(/^Prompt shown to you/), "Voice draft prompt");
      type(screen.getByLabelText(/Your answer/), "Voice transcript text.");
      await act(async () => {});
      expect(practiceDraftKeys()).toEqual([]);

      const direct = createBehavioralClient({ baseUrl: "http://fake.local", getAccessToken: async () => "t", fetch: api.fetch });
      const sessions = await direct.listPracticeSessions();
      if (sessions.status !== "ok") throw new Error("practice session listing failed");
      const sessionId = sessions.data[0].id;
      window.sessionStorage.setItem(
         `interviewnotes.behavioral-v2.practice-draft.v1:${sessionId}:0`,
         JSON.stringify({ prompt: "stale voice prompt", answer: "stale voice transcript", questionKey: "custom" }),
      );
      first.unmount();

      const second = renderWorkspace();
      await click(await screen.findByRole("tab", { name: "Room" }));
      expect(await screen.findByLabelText(/^Prompt shown to you/)).toHaveValue("");
      expect(screen.getByLabelText(/Your answer/)).toHaveValue("");
      second.unmount();
      window.sessionStorage.clear();
   });

   it("erases unsubmitted text-mock drafts when the local preview is reset", async () => {
      window.localStorage.clear();
      window.sessionStorage.clear();
      render(<BehavioralWorkspace source="fake" apiUrl={null} competencies={competencies} questions={questions} textMockEnabled />);

      await click(await screen.findByRole("tab", { name: "Room" }));
      await click(screen.getByRole("button", { name: "Start session" }));
      type(screen.getByLabelText(/^Prompt shown to you/), "Reset-sensitive prompt");
      type(screen.getByLabelText(/Your answer/), "Reset-sensitive answer.");
      await vi.waitFor(() => expect(practiceDraftKeys()).not.toEqual([]));

      await click(screen.getByRole("tab", { name: "Data" }));
      const resetSample = screen.getByRole("button", { name: "Reset sample" });
      resetSample.focus();
      await click(resetSample);
      let cancelReset = screen.getByRole("button", { name: "Cancel" });
      cancelReset.focus();
      await click(cancelReset);
      await vi.waitFor(() => expect(screen.getByRole("button", { name: "Reset sample" })).toHaveFocus());

      const startEmpty = screen.getByRole("button", { name: "Start empty" });
      startEmpty.focus();
      await click(startEmpty);
      cancelReset = screen.getByRole("button", { name: "Cancel" });
      cancelReset.focus();
      await click(cancelReset);
      await vi.waitFor(() => expect(screen.getByRole("button", { name: "Start empty" })).toHaveFocus());

      await click(screen.getByRole("button", { name: "Start empty" }));
      await click(screen.getByRole("button", { name: "Erase and start empty" }));
      expect(practiceDraftKeys()).toEqual([]);

      await click(await screen.findByRole("tab", { name: "Room" }));
      await click(screen.getByRole("button", { name: "Start session" }));
      expect(screen.getByLabelText(/^Prompt shown to you/)).toHaveValue("");
      expect(screen.getByLabelText(/Your answer/)).toHaveValue("");
      window.localStorage.clear();
      window.sessionStorage.clear();
   });

   it("posts a debrief fact back with the attestation it received", async () => {
      const posts: Record<string, unknown>[] = [];
      const wrapFetch = (base: typeof fetch): typeof fetch => async (input, init) => {
         const response = await base(input, init);
         if (String(input).includes("/ai/mock-debrief")) {
            const body = (await response.clone().json()) as { result: { suggested_claims: Record<string, unknown>[] } };
            body.result.suggested_claims = body.result.suggested_claims.map((claim, index) => ({ ...claim, attestation: `debrief-attest-${index}` }));
            return new Response(JSON.stringify(body), { status: response.status, headers: response.headers });
         }
         if (String(input).includes("/claims") && init?.method === "POST") posts.push(JSON.parse(String(init.body)));
         return response;
      };
      mount(sampleGraph(), "fake", false, { textMockEnabled: true }, wrapFetch);
      await click(await screen.findByRole("tab", { name: "Room" }));
      await click(screen.getByRole("button", { name: "Start session" }));
      type(screen.getByLabelText(/^Prompt shown to you/), "Tell me about the migration.");
      type(screen.getByLabelText(/Your answer/), "When the queue was retired, I owned the migration plan. Checkout latency dropped by 40 percent.");
      await click(screen.getByRole("button", { name: "Add answer" }));
      await click(screen.getByRole("button", { name: "Get feedback" }));
      expect(await screen.findByText("Generated feedback")).toBeInTheDocument();
      fireEvent.change(screen.getByLabelText("Experience for saved facts"), { target: { value: "exp-sample-migration" } });
      await click(screen.getAllByRole("button", { name: "Save as suggestion" })[0]);
      expect(posts[0]).toMatchObject({ provenance: "debrief", attestation: "debrief-attest-0" });
   });

   it("gates voice recording behind separate consent and stores only the deliberately edited answer", async () => {
      class FakeRecorder {
         static instances: FakeRecorder[] = [];
         state: "inactive" | "recording" = "inactive";
         mimeType = "audio/webm";
         ondataavailable: ((event: { data: Blob }) => void) | null = null;
         onstop: (() => void) | null = null;
         constructor(public stream: MediaStream) {
            FakeRecorder.instances.push(this);
         }
         start() {
            this.state = "recording";
         }
         stop() {
            this.state = "inactive";
            this.ondataavailable?.({ data: new Blob(["audio"], { type: this.mimeType }) });
            this.onstop?.();
         }
      }
      const stream = { getTracks: () => [{ stop: vi.fn() }] } as unknown as MediaStream;
      Object.defineProperty(navigator, "mediaDevices", {
         configurable: true,
         value: { getUserMedia: vi.fn(async () => stream) },
      });
      vi.stubGlobal("MediaRecorder", FakeRecorder);

      const api = mount(sampleGraph(), "fake", false, { textMockEnabled: true, voiceEnabled: true });
      await click(await screen.findByRole("tab", { name: "Room" }));
      fireEvent.change(screen.getByLabelText("Answer mode"), { target: { value: "voice" } });
      await click(screen.getByRole("button", { name: "Start session" }));
      expect(await screen.findByRole("heading", { name: "Voice mock session" })).toBeInTheDocument();
      expect(screen.getByText(/Separate voice consent/)).toBeInTheDocument();
      expect(screen.getByLabelText(/Your answer/)).toBeEnabled();

      const typeInstead = screen.getByRole("button", { name: "Type instead" });
      typeInstead.focus();
      await click(typeInstead);
      const reviewConsent = await screen.findByRole("button", { name: "Review voice consent" });
      await vi.waitFor(() => expect(reviewConsent).toHaveFocus());
      await click(reviewConsent);
      await vi.waitFor(() => expect(screen.getByRole("button", { name: "Accept voice consent" })).toHaveFocus());

      await click(screen.getByRole("button", { name: "Accept voice consent" }));
      expect(await screen.findByRole("button", { name: "Record answer" })).toBeEnabled();
      await vi.waitFor(() => expect(screen.getByRole("button", { name: "Record answer" })).toHaveFocus());
      fireEvent.click(screen.getByRole("button", { name: "Record answer" }));
      expect(await screen.findByText("Recording…")).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Stop recording" }));

      const textarea = await screen.findByLabelText(/Your answer/);
      expect(textarea).toHaveValue("I owned the incident response, coordinated the rollback, and documented what changed for the team.");
      type(textarea, "Edited voice answer in my own words.");
      type(screen.getByLabelText(/^Prompt shown to you/), "Voice prompt");
      await click(screen.getByRole("button", { name: "Add answer" }));
      expect(await screen.findByText("Edited voice answer in my own words.")).toBeInTheDocument();
      const direct = createBehavioralClient({ baseUrl: "http://fake.local", getAccessToken: async () => "t", fetch: api.fetch });
      const listed = await direct.listPracticeSessions();
      expect(listed.status).toBe("ok");
      if (listed.status !== "ok") throw new Error("practice session listing failed");
      expect(JSON.stringify(listed.data[0].turns)).not.toContain("incident response");

      const withdraw = screen.getByRole("button", { name: "Withdraw voice consent" });
      withdraw.focus();
      await click(withdraw);
      expect(await screen.findByText(/Voice consent was not accepted|Separate voice consent/)).toBeInTheDocument();
      await vi.waitFor(() => expect(screen.getByRole("button", { name: "Accept voice consent" })).toHaveFocus());
      expect(screen.getByLabelText(/Your answer/)).toBeEnabled();
   });

   it("keeps a typed draft when a voice transcript arrives", async () => {
      class DraftRecorder {
         state: "inactive" | "recording" = "inactive";
         mimeType = "audio/webm";
         ondataavailable: ((event: { data: Blob }) => void) | null = null;
         onstop: (() => void) | null = null;
         start() {
            this.state = "recording";
         }
         stop() {
            this.state = "inactive";
            this.ondataavailable?.({ data: new Blob(["audio"], { type: this.mimeType }) });
            this.onstop?.();
         }
      }
      Object.defineProperty(navigator, "mediaDevices", {
         configurable: true,
         value: { getUserMedia: vi.fn(async () => ({ getTracks: () => [{ stop: vi.fn() }] }) as unknown as MediaStream) },
      });
      vi.stubGlobal("MediaRecorder", DraftRecorder);

      mount(sampleGraph(), "fake", false, { textMockEnabled: true, voiceEnabled: true });
      await click(await screen.findByRole("tab", { name: "Room" }));
      fireEvent.change(screen.getByLabelText("Answer mode"), { target: { value: "voice" } });
      await click(screen.getByRole("button", { name: "Start session" }));
      await click(await screen.findByRole("button", { name: "Accept voice consent" }));
      type(screen.getByLabelText(/Your answer/), "Typed draft I already wrote.");
      fireEvent.click(await screen.findByRole("button", { name: "Record answer" }));
      fireEvent.click(await screen.findByRole("button", { name: "Stop recording" }));

      await vi.waitFor(() =>
         expect(screen.getByLabelText(/Your answer/)).toHaveValue(
            "Typed draft I already wrote.\n\nI owned the incident response, coordinated the rollback, and documented what changed for the team.",
         ),
      );
   });

   it("keeps voice consent withdrawal available when a voice session is full", async () => {
      mount(sampleGraph(), "fake", false, { textMockEnabled: true, voiceEnabled: true });
      await click(await screen.findByRole("tab", { name: "Room" }));
      fireEvent.change(screen.getByLabelText("Answer mode"), { target: { value: "voice" } });
      await click(screen.getByRole("button", { name: "Start session" }));
      await click(await screen.findByRole("button", { name: "Accept voice consent" }));

      for (let index = 1; index <= 10; index += 1) {
         type(screen.getByLabelText(/^Prompt shown to you/), `Prompt ${index}`);
         type(screen.getByLabelText(/Your answer/), `Typed answer ${index}.`);
         await click(screen.getByRole("button", { name: "Add answer" }));
         expect(await screen.findByText(`Typed answer ${index}.`)).toBeInTheDocument();
      }

      expect(await screen.findByText("This session has the maximum of 10 answers.")).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Record answer" })).toBeNull();
      const withdraw = await screen.findByRole("button", { name: "Withdraw voice consent" });
      await click(withdraw);
      await vi.waitFor(() => expect(screen.queryByRole("button", { name: "Withdraw voice consent" })).toBeNull());
   });

   it("moves focus to the session heading when withdrawal leaves voice unavailable", async () => {
      const wrapFetch = (base: typeof fetch): typeof fetch => async (input, init) => {
         const response = await base(input, init);
         if (String(input).includes("/voice-consent/withdraw") && init?.method === "POST") {
            const body = (await response.clone().json()) as Record<string, unknown>;
            return new Response(JSON.stringify({ ...body, voice_available: false }), { status: response.status, headers: response.headers });
         }
         return response;
      };
      mount(sampleGraph(), "fake", false, { textMockEnabled: true, voiceEnabled: true }, wrapFetch);
      await click(await screen.findByRole("tab", { name: "Room" }));
      fireEvent.change(screen.getByLabelText("Answer mode"), { target: { value: "voice" } });
      await click(screen.getByRole("button", { name: "Start session" }));
      await click(await screen.findByRole("button", { name: "Accept voice consent" }));

      const withdraw = await screen.findByRole("button", { name: "Withdraw voice consent" });
      withdraw.focus();
      await click(withdraw);

      expect(await screen.findByRole("button", { name: "Accept voice consent" })).toBeDisabled();
      await vi.waitFor(() => expect(screen.getByRole("heading", { name: "Voice mock session" })).toHaveFocus());
   });

   it("keeps the typed fallback usable when microphone permission is denied", async () => {
      Object.defineProperty(navigator, "mediaDevices", {
         configurable: true,
         value: { getUserMedia: vi.fn(async () => Promise.reject(new Error("denied"))) },
      });
      vi.stubGlobal("MediaRecorder", class {});
      mount(sampleGraph(), "fake", false, { textMockEnabled: true, voiceEnabled: true });
      await click(await screen.findByRole("tab", { name: "Room" }));
      fireEvent.change(screen.getByLabelText("Answer mode"), { target: { value: "voice" } });
      await click(screen.getByRole("button", { name: "Start session" }));
      await click(await screen.findByRole("button", { name: "Accept voice consent" }));
      fireEvent.click(await screen.findByRole("button", { name: "Record answer" }));
      expect(await screen.findByRole("alert")).toHaveTextContent("The microphone was unavailable or permission was denied. The typed answer box remains fully usable.");
      expect(screen.getByLabelText(/Your answer/)).toBeEnabled();
   });

   it("blocks a second microphone start while permission is pending", async () => {
      class PendingRecorder {
         static instances: PendingRecorder[] = [];
         state = "inactive";
         mimeType = "audio/webm";
         ondataavailable: ((event: BlobEvent) => void) | null = null;
         onstop: (() => void) | null = null;
         constructor() {
            PendingRecorder.instances.push(this);
         }
         start() {
            this.state = "recording";
         }
         stop() {
            this.state = "inactive";
         }
      }
      const stopTrack = vi.fn();
      const stream = { getTracks: () => [{ stop: stopTrack }] } as unknown as MediaStream;
      const grants: Array<(stream: MediaStream) => void> = [];
      const getUserMedia = vi.fn(() => new Promise<MediaStream>((resolve) => grants.push(resolve)));
      Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia } });
      vi.stubGlobal("MediaRecorder", PendingRecorder);

      mount(sampleGraph(), "fake", false, { textMockEnabled: true, voiceEnabled: true });
      await click(await screen.findByRole("tab", { name: "Room" }));
      fireEvent.change(screen.getByLabelText("Answer mode"), { target: { value: "voice" } });
      await click(screen.getByRole("button", { name: "Start session" }));
      await click(await screen.findByRole("button", { name: "Accept voice consent" }));

      const record = await screen.findByRole("button", { name: "Record answer" });
      fireEvent.click(record);
      fireEvent.click(record);
      expect(getUserMedia).toHaveBeenCalledOnce();
      expect(await screen.findByRole("button", { name: "Requesting microphone…" })).toBeDisabled();
      expect(screen.getByRole("button", { name: "Withdraw voice consent" })).toBeEnabled();

      await act(async () => grants[0](stream));
      expect(await screen.findByRole("button", { name: "Stop recording" })).toBeInTheDocument();
      expect(PendingRecorder.instances).toHaveLength(1);
   });

   it("does not resume a pending microphone request when consent is withdrawn and accepted again", async () => {
      class NeverStartedRecorder {
         static instances: NeverStartedRecorder[] = [];
         constructor() {
            NeverStartedRecorder.instances.push(this);
         }
      }
      const stopTrack = vi.fn();
      const stream = { getTracks: () => [{ stop: stopTrack }] } as unknown as MediaStream;
      let grantPermission: (stream: MediaStream) => void = () => undefined;
      Object.defineProperty(navigator, "mediaDevices", {
         configurable: true,
         value: { getUserMedia: vi.fn(() => new Promise<MediaStream>((resolve) => { grantPermission = resolve; })) },
      });
      vi.stubGlobal("MediaRecorder", NeverStartedRecorder);

      mount(sampleGraph(), "fake", false, { textMockEnabled: true, voiceEnabled: true });
      await click(await screen.findByRole("tab", { name: "Room" }));
      fireEvent.change(screen.getByLabelText("Answer mode"), { target: { value: "voice" } });
      await click(screen.getByRole("button", { name: "Start session" }));
      await click(await screen.findByRole("button", { name: "Accept voice consent" }));
      fireEvent.click(await screen.findByRole("button", { name: "Record answer" }));

      const withdraw = await screen.findByRole("button", { name: "Withdraw voice consent" });
      expect(withdraw).toBeEnabled();
      await click(withdraw);
      expect(await screen.findByText("Separate voice consent")).toBeInTheDocument();
      await click(screen.getByRole("button", { name: "Accept voice consent" }));
      expect(await screen.findByRole("button", { name: "Record answer" })).toBeInTheDocument();

      await act(async () => grantPermission(stream));
      await vi.waitFor(() => expect(stopTrack).toHaveBeenCalledOnce());
      expect(NeverStartedRecorder.instances).toHaveLength(0);
      expect(screen.queryByRole("button", { name: "Stop recording" })).toBeNull();
   });

   it("does not insert a transcript when consent is withdrawn while transcription is pending", async () => {
      class ControlledRecorder {
         state: "inactive" | "recording" = "inactive";
         mimeType = "audio/webm";
         ondataavailable: ((event: { data: Blob }) => void) | null = null;
         onstop: (() => void) | null = null;
         start() {
            this.state = "recording";
         }
         stop() {
            this.state = "inactive";
            this.ondataavailable?.({ data: new Blob(["audio"], { type: this.mimeType }) });
            this.onstop?.();
         }
      }
      Object.defineProperty(navigator, "mediaDevices", {
         configurable: true,
         value: { getUserMedia: vi.fn(async () => ({ getTracks: () => [{ stop: vi.fn() }] }) as unknown as MediaStream) },
      });
      vi.stubGlobal("MediaRecorder", ControlledRecorder);
      let releaseTranscription: (() => void) | undefined;
      mount(sampleGraph(), "fake", false, { textMockEnabled: true, voiceEnabled: true }, (base) => async (input, init) => {
         const url = typeof input === "string" ? input : input instanceof Request ? input.url : input.toString();
         const response = base(input, init);
         if (url.includes("/transcribe")) await new Promise<void>((resolve) => { releaseTranscription = resolve; });
         return response;
      });
      await click(await screen.findByRole("tab", { name: "Room" }));
      fireEvent.change(screen.getByLabelText("Answer mode"), { target: { value: "voice" } });
      await click(screen.getByRole("button", { name: "Start session" }));
      await click(await screen.findByRole("button", { name: "Accept voice consent" }));
      fireEvent.click(await screen.findByRole("button", { name: "Record answer" }));
      fireEvent.click(await screen.findByRole("button", { name: "Stop recording" }));
      await vi.waitFor(() => expect(releaseTranscription).toBeDefined());

      await click(screen.getByRole("button", { name: "Withdraw voice consent" }));
      releaseTranscription?.();
      expect(await screen.findByRole("alert")).toHaveTextContent("Voice consent was withdrawn before the transcript returned. Nothing was added.");
      expect(screen.getByLabelText(/Your answer/)).toHaveValue("");
   });

   it("does not start recording when microphone permission arrives after leaving the session", async () => {
      class NeverStartedRecorder {
         static instances: NeverStartedRecorder[] = [];
         constructor() {
            NeverStartedRecorder.instances.push(this);
         }
      }
      const stopTrack = vi.fn();
      const stream = { getTracks: () => [{ stop: stopTrack }] } as unknown as MediaStream;
      let grantPermission: (stream: MediaStream) => void = () => undefined;
      Object.defineProperty(navigator, "mediaDevices", {
         configurable: true,
         value: { getUserMedia: vi.fn(() => new Promise<MediaStream>((resolve) => { grantPermission = resolve; })) },
      });
      vi.stubGlobal("MediaRecorder", NeverStartedRecorder);

      mount(sampleGraph(), "fake", false, { textMockEnabled: true, voiceEnabled: true });
      await click(await screen.findByRole("tab", { name: "Room" }));
      fireEvent.change(screen.getByLabelText("Answer mode"), { target: { value: "voice" } });
      await click(screen.getByRole("button", { name: "Start session" }));
      await click(await screen.findByRole("button", { name: "Accept voice consent" }));
      fireEvent.click(await screen.findByRole("button", { name: "Record answer" }));
      await click(screen.getByRole("button", { name: "All sessions" }));

      await act(async () => grantPermission(stream));
      await vi.waitFor(() => expect(stopTrack).toHaveBeenCalledOnce());
      expect(NeverStartedRecorder.instances).toHaveLength(0);
   });

   it("reloads a text mock session after a version conflict so the next save uses the latest version", async () => {
      const api = mount(sampleGraph(), "fake", false, { textMockEnabled: true });
      await click(await screen.findByRole("tab", { name: "Room" }));
      await click(screen.getByRole("button", { name: "Start session" }));
      type(screen.getByLabelText(/^Prompt shown to you/), "Prompt one");
      type(screen.getByLabelText(/Your answer/), "First answer.");
      await click(screen.getByRole("button", { name: "Add answer" }));
      expect(await screen.findByText("First answer.")).toBeInTheDocument();
      await click(screen.getByRole("button", { name: "Get feedback" }));
      expect(await screen.findByText("Generated feedback")).toBeInTheDocument();

      const direct = createBehavioralClient({ baseUrl: "http://fake.local", getAccessToken: async () => "t", fetch: api.fetch });
      const listed = await direct.listPracticeSessions();
      expect(listed.status).toBe("ok");
      if (listed.status !== "ok") throw new Error("practice session listing failed");
      const row = listed.data[0];
      expect((await direct.updatePracticeSession(row.id, { expected_version: row.version, turn: { prompt_snapshot: "External prompt", transcript: "Externally saved answer." } })).status).toBe("ok");

      type(screen.getByLabelText(/^Prompt shown to you/), "Prompt two");
      type(screen.getByLabelText(/Your answer/), "Retried answer.");
      await click(screen.getByRole("button", { name: "Add answer" }));
      expect(await screen.findByText("Externally saved answer.")).toBeInTheDocument();
      expect(screen.queryByText("Generated feedback")).toBeNull();

      await click(screen.getByRole("button", { name: "Add answer" }));
      expect(await screen.findByText("Retried answer.")).toBeInTheDocument();
      const after = await direct.getPracticeSession(row.id);
      expect(after.status).toBe("ok");
      if (after.status !== "ok") throw new Error("practice session reload failed");
      expect(after.data.turns).toHaveLength(3);
   });

   it("does not accept another answer while feedback is being written", async () => {
      const api = createFakeBehavioralApi({ initial: sampleGraph() });
      let release: (() => void) | undefined;
      const blocker = new Promise<void>((resolve) => {
         release = resolve;
      });
      const delaying: typeof fetch = async (input, init) => {
         if (String(input).includes("/ai/mock-debrief")) await blocker;
         return api.fetch(input, init);
      };
      render(
         <BehavioralWorkspace
            source="fake"
            apiUrl="http://fake.local"
            competencies={competencies}
            questions={questions}
            textMockEnabled
            fetch={delaying}
            getAccessToken={async () => "t"}
         />,
      );
      await click(await screen.findByRole("tab", { name: "Room" }));
      await click(screen.getByRole("button", { name: "Start session" }));
      type(screen.getByLabelText(/^Prompt shown to you/), "Prompt one");
      type(screen.getByLabelText(/Your answer/), "First answer.");
      await click(screen.getByRole("button", { name: "Add answer" }));
      expect(await screen.findByText("First answer.")).toBeInTheDocument();

      type(screen.getByLabelText(/^Prompt shown to you/), "Prompt two");
      type(screen.getByLabelText(/Your answer/), "Answer typed while feedback runs.");
      fireEvent.click(screen.getByRole("button", { name: "Get feedback" }));
      expect(await screen.findByRole("button", { name: "Writing…" })).toBeDisabled();
      expect(screen.getByRole("button", { name: "Add answer" })).toBeDisabled();

      await act(async () => release?.());
      expect(await screen.findByText("Generated feedback")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Add answer" })).toBeEnabled();
   });

   it("keeps text mock behind its own flag", async () => {
      mount(sampleGraph());
      await click(await screen.findByRole("tab", { name: "Room" }));
      expect(screen.queryByRole("button", { name: "Start session" })).not.toBeInTheDocument();
   });

   it("against the API: export and delete-all go to the Prepare data page; backup copy reflects API mode", async () => {
      mount(sampleGraph(), "api");
      await click(await screen.findByRole("tab", { name: "Data" }));
      expect(await screen.findByRole("link", { name: "your preparation data" })).toHaveAttribute("href", "/prepare/data");
      expect(screen.getByRole("link", { name: "Privacy & AI Use" })).toHaveAttribute("href", "/privacy");
      expect(screen.getByRole("link", { name: "the preparation data page" })).toHaveAttribute("href", "/prepare/data");
      expect(screen.queryByRole("button", { name: "Delete all" })).toBeNull();
      expect(screen.queryByRole("button", { name: /Deletion journal/i })).toBeNull();
      const journal = screen.getByText(/deletion journal keeps it deleted/);
      expect(journal).not.toHaveTextContent(/not running yet/i);
      expect(journal).not.toHaveTextContent(/no real career data/i);
      expect(journal).toHaveTextContent(/nothing for you to do here/);
      expect(screen.queryByRole("button", { name: "Reset sample" })).toBeNull();
   });

   it("deletes everything on the fake after typed confirmation", async () => {
      const api = mount(sampleGraph());
      await click(await screen.findByRole("tab", { name: "Data" }));
      const button = await screen.findByRole("button", { name: "Delete all" });
      expect(button).toBeDisabled();
      type(screen.getByLabelText(/Type "delete" to confirm/), "delete");
      window.sessionStorage.setItem("interviewnotes.behavioral-v2.practice-draft.v1:practice-0001:0", JSON.stringify({ prompt: "unsent", answer: "unsent", questionKey: "custom" }));
      await click(button);
      expect(api.snapshot().experiences).toEqual([]);
      expect(practiceDraftKeys()).toEqual([]);
      await vi.waitFor(() => expect(screen.getByRole("heading", { name: "Your data" })).toHaveFocus());
      await click(screen.getByRole("tab", { name: "Timeline" }));
      expect(await screen.findByText(/No experiences yet/)).toBeInTheDocument();
   });

   it("imports pasted résumé text into unconfirmed facts behind its capability flag", async () => {
      const api = mount(sampleGraph(), "fake", false, { importEnabled: true });
      const facts = await screen.findByRole("region", { name: "Facts for Sample: Backend engineer, payments platform" });
      await click(within(facts).getByText("Import résumé or profile text"));
      const form = within(facts).getByRole("form", { name: "Import text into Sample: Backend engineer, payments platform" });
      expect(within(form).getByText(/full pasted text is not stored/)).toBeInTheDocument();

      const pasted = "I led migration project CODEXXYZ. Delivery improved by 40% after CODEXXYZ ended.";
      type(within(form).getByLabelText(/^Pasted résumé or profile text/), pasted);
      await click(within(form).getByRole("button", { name: "Extract facts to review" }));

      expect(await screen.findByText(/2 facts added as unconfirmed/)).toBeInTheDocument();
      const rows = api.snapshot().claims.filter((claim) => claim.provenance === "resume_import");
      expect(rows).toHaveLength(2);
      expect(rows.every((claim) => claim.status === "suggested" && claim.confirmed_at === null)).toBe(true);
      expect(window.localStorage.getItem("interviewnotes.behavioral-v2.fake-graph.v1") ?? "").not.toContain(pasted);

      expect(screen.queryByRole("region", { name: "Import batch metadata" })).not.toBeInTheDocument();
      await click(screen.getByRole("tab", { name: "Data" }));
      const metadata = screen.getByRole("region", { name: "Import batch metadata" });
      expect(await within(metadata).findByText(/Résumé text/)).toBeInTheDocument();
      const deleteMetadata = within(metadata).getByRole("button", { name: "Delete metadata…" });
      deleteMetadata.focus();
      await click(deleteMetadata);
      const cancelDelete = within(metadata).getByRole("button", { name: "Cancel" });
      cancelDelete.focus();
      await click(cancelDelete);
      await vi.waitFor(() => expect(within(metadata).getByRole("button", { name: "Delete metadata…" })).toHaveFocus());

      await click(within(metadata).getByRole("button", { name: "Delete metadata…" }));
      await click(within(metadata).getByRole("button", { name: "Delete metadata" }));
      expect(await within(metadata).findByText("No import batches yet.")).toBeInTheDocument();
      expect(api.snapshot().claims.filter((claim) => claim.provenance === "resume_import")).toHaveLength(2);
      await vi.waitFor(() => expect(within(metadata).getByRole("heading", { name: "Import batch metadata" })).toHaveFocus());
   });

   it("shows Premium entitlement messaging for import metadata instead of a generic read failure", async () => {
      mount(sampleGraph(), "fake", false, { importEnabled: true }, (base) => async (input, init) => {
         const url = new URL(String(input));
         if (url.pathname === "/me/prep/imports" && (init?.method ?? "GET") === "GET") {
            return new Response(JSON.stringify({ code: "ai_not_entitled" }), { status: 403, headers: { "Content-Type": "application/json" } });
         }
         return base(input, init);
      });

      await click(await screen.findByRole("tab", { name: "Data" }));
      const metadata = await screen.findByRole("region", { name: "Import batch metadata" });
      expect(await within(metadata).findByText(/This feature needs Premium/)).toBeInTheDocument();
      expect(within(metadata).queryByText(/could not be read/i)).toBeNull();
   });

   it("keeps pasted text import hidden unless its capability flag is enabled", async () => {
      mount(sampleGraph());
      const facts = await screen.findByRole("region", { name: "Facts for Sample: Backend engineer, payments platform" });
      expect(within(facts).queryByText("Import résumé or profile text")).toBeNull();
   });

   it("checks pasted job text against confirmed stories without storing the input", async () => {
      const api = mount(sampleGraph(), "fake", false, { jdFitEnabled: true });
      await click(await screen.findByRole("tab", { name: "Evidence Grid" }));
      const panel = screen.getByRole("region", { name: "Check a job description" });
      const pasted = "This role has ownership of critical production services. You have partnered with cross-functional teams.";
      type(within(panel).getByLabelText(/^Job description/), pasted);
      await click(within(panel).getByRole("button", { name: "Check fit" }));

      expect(await within(panel).findByText("Ownership and accountability")).toBeInTheDocument();
      expect(within(panel).getByText("Thin", { selector: "[data-slot=badge]" })).toBeInTheDocument();
      expect(within(panel).getByText("Collaboration across teams and disciplines")).toBeInTheDocument();
      expect(within(panel).getByText("Gap", { selector: "[data-slot=badge]" })).toBeInTheDocument();
      expect(within(panel).getByText(/This role has ownership/, { selector: "blockquote" })).toBeInTheDocument();
      expect(JSON.stringify(api.snapshot())).not.toContain("critical production services");
      expect(window.localStorage.getItem("interviewnotes.behavioral-v2.fake-graph.v1") ?? "").not.toContain("critical production services");

      await click(within(panel).getByRole("button", { name: "Sample: Migrating checkout off the old queue" }));
      expect(await screen.findByRole("article", { name: "Sample: Migrating checkout off the old queue" })).toBeInTheDocument();
   });

   it("keeps pasted job fit hidden unless its capability flag is enabled", async () => {
      mount(sampleGraph());
      await click(await screen.findByRole("tab", { name: "Evidence Grid" }));
      expect(screen.queryByRole("region", { name: "Check a job description" })).toBeNull();
   });

   it("reports a failed write as an error and never as saved", async () => {
      const api = createFakeBehavioralApi({ initial: sampleGraph() });
      const failing: typeof fetch = async (input, init) => ((init?.method ?? "GET") === "GET" ? api.fetch(input, init) : new Response(null, { status: 503 }));
      render(<BehavioralWorkspace source="fake" apiUrl="http://fake.local" competencies={competencies} questions={questions} fetch={failing} />);
      await click(await screen.findByRole("button", { name: "Confirm: Reduced on-call pages for the ledger service." }));
      expect(screen.getByRole("alert")).toHaveTextContent(/could not confirm the change was saved/i);
      expect(screen.queryByText("Fact confirmed.")).toBeNull();
   });

   it("runs an in-app weekly check-in and stores only chosen facts as suggestions", async () => {
      const api = mount(sampleGraph(), "fake", false, { checkInEnabled: true });
      await click(await screen.findByRole("tab", { name: /Check-in/ }));
      fireEvent.change(await screen.findByLabelText("Weekly prompt day"), { target: { value: String((new Date().getUTCDay() + 6) % 7) } });
      await click(screen.getByRole("button", { name: "Turn on weekly check-in" }));
      await click(await screen.findByRole("button", { name: "Start this week's check-in" }));
      expect(await screen.findByText(/What changed in/)).toBeInTheDocument();
      expect(screen.getByText(/Sends this answer with the selected experience title and organization/)).toBeInTheDocument();

      const answer = "I reduced the retry backlog. Errors dropped by 30% after the fix.";
      type(screen.getByLabelText("Your answer"), answer);
      const suggest = screen.getByRole("button", { name: "Suggest facts from answer" });
      suggest.focus();
      await click(suggest);
      expect(await screen.findByText("Choose what is accurate")).toBeInTheDocument();
      const discard = screen.getByRole("button", { name: "Discard suggestions" });
      discard.focus();
      await click(discard);
      await vi.waitFor(() => expect(screen.getByRole("button", { name: "Suggest facts from answer" })).toHaveFocus());

      await click(screen.getByRole("button", { name: "Suggest facts from answer" }));
      expect(await screen.findByText("Choose what is accurate")).toBeInTheDocument();
      type(screen.getByLabelText("Your answer"), "");
      const discardEmptyAnswer = screen.getByRole("button", { name: "Discard suggestions" });
      discardEmptyAnswer.focus();
      await click(discardEmptyAnswer);
      await vi.waitFor(() => expect(screen.getByLabelText("Your answer")).toHaveFocus());

      type(screen.getByLabelText("Your answer"), answer);
      await click(screen.getByRole("button", { name: "Suggest facts from answer" }));
      expect(await screen.findByText("Choose what is accurate")).toBeInTheDocument();
      fireEvent.click(screen.getAllByRole("checkbox")[0]);
      await click(screen.getByRole("button", { name: "Save 1 selected as suggestions" }));

      const saved = api.snapshot().claims.find((claim) => claim.provenance === "check_in");
      expect(saved).toMatchObject({ status: "suggested", text: "I reduced the retry backlog.", source_excerpt: "I reduced the retry backlog." });
      expect(JSON.stringify(api.snapshot())).not.toContain(answer);

      await click(screen.getByRole("button", { name: "Done this week" }));
      expect(await screen.findByText("This week is settled")).toBeInTheDocument();
      expect(screen.queryByLabelText("Your answer")).toBeNull();
      expect(api.snapshotCheckIn()?.snoozed_until).not.toBeNull();

      const reset = screen.getByRole("button", { name: "Reset check-in…" });
      reset.focus();
      await click(reset);
      const cancelReset = screen.getByRole("button", { name: "Cancel" });
      cancelReset.focus();
      await click(cancelReset);
      await vi.waitFor(() => expect(screen.getByRole("button", { name: "Reset check-in…" })).toHaveFocus());

      await click(screen.getByRole("button", { name: "Reset check-in…" }));
      await click(screen.getByRole("button", { name: "Remove preference" }));
      expect(await screen.findByRole("heading", { name: "Weekly check-in" })).toBeInTheDocument();
      await vi.waitFor(() => expect(screen.getByRole("heading", { name: "Weekly check-in" })).toHaveFocus());
   });

   it("posts a check-in fact back with the capture attestation it received", async () => {
      const api = createFakeBehavioralApi({ initial: sampleGraph() });
      await api.fetch("/me/prep/check-in", {
         method: "POST",
         headers: { Authorization: "Bearer external", "Content-Type": "application/json" },
         body: JSON.stringify({ weekday: (new Date().getUTCDay() + 6) % 7 }),
      });
      await api.fetch("/me/prep/check-in/prompt", {
         method: "POST",
         headers: { Authorization: "Bearer external", "Content-Type": "application/json" },
         body: JSON.stringify({ expected_version: 1 }),
      });
      const posts: Record<string, unknown>[] = [];
      const fetch: typeof globalThis.fetch = async (input, init) => {
         const response = await api.fetch(input, init);
         if (String(input).includes("/ai/capture")) {
            const body = (await response.clone().json()) as { result: { claims: Record<string, unknown>[] } };
            body.result.claims = body.result.claims.map((claim, index) => ({ ...claim, attestation: `attest-${index}` }));
            return new Response(JSON.stringify(body), { status: response.status, headers: response.headers });
         }
         if (String(input).includes("/claims") && init?.method === "POST") posts.push(JSON.parse(String(init.body)));
         return response;
      };
      const client = createBehavioralClient({ baseUrl: "http://fake.local", fetch, getAccessToken: async () => "t" });
      const actions: GraphActions = { busy: false, announce: vi.fn(), run: async (action) => action() };
      render(
         <CheckInView
            graph={api.snapshot()}
            client={client}
            actions={actions}
            answer="I reduced the retry backlog. Errors dropped by 30% after the fix."
            onAnswerChange={vi.fn()}
            targetChoice="exp-sample-migration"
            onTargetChoice={vi.fn()}
         />,
      );

      await click(await screen.findByRole("button", { name: "Suggest facts from answer" }));
      fireEvent.click((await screen.findAllByRole("checkbox"))[0]);
      await click(screen.getByRole("button", { name: "Save 1 selected as suggestions" }));
      expect(posts[0]).toMatchObject({ provenance: "check_in", attestation: "attest-0" });
   });

   it("discards check-in suggestions when the target experience changes", async () => {
      const api = mount(sampleGraph(), "fake", false, { checkInEnabled: true });
      await click(await screen.findByRole("tab", { name: /Check-in/ }));
      fireEvent.change(await screen.findByLabelText("Weekly prompt day"), { target: { value: String((new Date().getUTCDay() + 6) % 7) } });
      await click(screen.getByRole("button", { name: "Turn on weekly check-in" }));
      await click(await screen.findByRole("button", { name: "Start this week's check-in" }));

      const answer = "I reduced the retry backlog. Errors dropped by 30% after the fix.";
      type(screen.getByLabelText("Your answer"), answer);
      await click(screen.getByRole("button", { name: "Suggest facts from answer" }));
      expect(await screen.findByText("Choose what is accurate")).toBeInTheDocument();
      fireEvent.change(screen.getByLabelText("Add facts to"), { target: { value: "exp-sample-migration" } });
      expect(screen.queryByText("Choose what is accurate")).toBeNull();
      expect(screen.getByLabelText("Your answer")).toHaveValue(answer);

      await click(screen.getByRole("tab", { name: /Timeline/ }));
      await click(screen.getByRole("tab", { name: /Check-in/ }));
      expect(await screen.findByLabelText("Add facts to")).toHaveValue("exp-sample-migration");
      expect(screen.getByLabelText("Your answer")).toHaveValue(answer);

      await click(screen.getByRole("button", { name: "Suggest facts from answer" }));
      expect(await screen.findByText("Choose what is accurate")).toBeInTheDocument();
      fireEvent.click(screen.getAllByRole("checkbox")[0]);
      await click(screen.getByRole("button", { name: "Save 1 selected as suggestions" }));
      expect(api.snapshot().claims.find((claim) => claim.provenance === "check_in")).toMatchObject({ experience_id: "exp-sample-migration" });
   });

   it("does not file existing check-in suggestions under a fallback target after deletion", async () => {
      const api = createFakeBehavioralApi({ initial: sampleGraph() });
      await api.fetch("/me/prep/check-in", {
         method: "POST",
         headers: { Authorization: "Bearer external", "Content-Type": "application/json" },
         body: JSON.stringify({ weekday: (new Date().getUTCDay() + 6) % 7 }),
      });
      await api.fetch("/me/prep/check-in/prompt", {
         method: "POST",
         headers: { Authorization: "Bearer external", "Content-Type": "application/json" },
         body: JSON.stringify({ expected_version: 1 }),
      });
      const client = createBehavioralClient({ baseUrl: "http://fake.local", fetch: api.fetch, getAccessToken: async () => "t" });
      const actions: GraphActions = { busy: false, announce: vi.fn(), run: async (action) => action() };
      const answer = "I reduced the retry backlog. Errors dropped by 30% after the fix.";
      const props = {
         client,
         actions,
         answer,
         onAnswerChange: vi.fn(),
         targetChoice: "exp-sample-migration",
         onTargetChoice: vi.fn(),
      };
      const view = render(<CheckInView {...props} graph={api.snapshot()} />);

      expect(await screen.findByLabelText("Add facts to")).toHaveValue("exp-sample-migration");
      await click(screen.getByRole("button", { name: "Suggest facts from answer" }));
      expect(await screen.findByText("Choose what is accurate")).toBeInTheDocument();
      fireEvent.click(screen.getAllByRole("checkbox")[0]);

      await api.fetch("/me/prep/experiences/exp-sample-migration", { method: "DELETE", headers: { Authorization: "Bearer external" } });
      view.rerender(<CheckInView {...props} graph={api.snapshot()} />);

      expect(await screen.findByLabelText("Add facts to")).toHaveValue("exp-sample-platform");
      expect(screen.getByText(/The target experience changed before these suggestions were saved/)).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /Save .* selected as suggestions/ })).toBeNull();
      expect(api.snapshot().claims.some((claim) => claim.provenance === "check_in")).toBe(false);
      expect(screen.getByRole("button", { name: "Suggest facts from answer" })).toBeEnabled();
   });

   it("keeps an unsubmitted check-in answer in page memory while adding a target experience", async () => {
      mount(undefined, "fake", false, { checkInEnabled: true });
      await click(await screen.findByRole("tab", { name: /Check-in/ }));
      fireEvent.change(await screen.findByLabelText("Weekly prompt day"), { target: { value: String((new Date().getUTCDay() + 6) % 7) } });
      await click(screen.getByRole("button", { name: "Turn on weekly check-in" }));
      await click(await screen.findByRole("button", { name: "Start this week's check-in" }));

      const answer = "I untangled the retry backlog before lunch.";
      type(screen.getByLabelText("Your answer"), answer);
      await click(screen.getByRole("tab", { name: /Timeline/ }));
      await click(await screen.findByRole("button", { name: "Add an experience" }));
      const form = screen.getByRole("form", { name: "Add an experience" });
      type(within(form).getByLabelText(/^Title/), "Payments engineer");
      type(within(form).getByLabelText(/^Started/), "2024-02");
      await click(within(form).getByRole("button", { name: "Add to timeline" }));
      expect(await screen.findByRole("heading", { name: "Payments engineer" })).toBeInTheDocument();

      await click(screen.getByRole("tab", { name: /Check-in/ }));
      expect(await screen.findByLabelText("Your answer")).toHaveValue(answer);
      expect(screen.getByLabelText("Add facts to")).not.toBeDisabled();
   });


   it("links promotion evidence live, derives a copy-only packet and profile suggestions behind its capability flag", async () => {
      const api = mount(sampleGraph(), "fake", false, { promotionEnabled: true });
      expect(await screen.findByRole("tab", { name: /Promotion/ })).toBeInTheDocument();
      await click(screen.getByRole("tab", { name: /Promotion/ }));

      type(screen.getByLabelText(/^Criterion/), "Mentors engineers");
      type(screen.getByLabelText(/^Level/), "Senior");
      await click(screen.getByRole("button", { name: "Add criterion" }));
      expect(await screen.findByRole("heading", { name: "Mentors engineers" })).toBeInTheDocument();
      expect(screen.getByText(/0 confirmed evidence facts; 0 linked facts not counting/)).toBeInTheDocument();

      type(screen.getByLabelText("Link evidence"), "clm-s1");
      await click(screen.getByRole("button", { name: "Link evidence" }));
      expect(await screen.findByText(/Thin: 1 confirmed evidence fact/)).toBeInTheDocument();
      type(screen.getByLabelText("Link evidence"), "clm-s2");
      await click(screen.getByRole("button", { name: "Link evidence" }));
      expect(await screen.findByText(/Covered: 2 confirmed evidence facts/)).toBeInTheDocument();

      const editCriterion = screen.getByRole("button", { name: "Edit criterion" });
      editCriterion.focus();
      await click(editCriterion);
      const cancelEdit = screen.getByRole("button", { name: "Cancel edit" });
      cancelEdit.focus();
      await click(cancelEdit);
      await vi.waitFor(() => expect(screen.getByRole("button", { name: "Edit criterion" })).toHaveFocus());

      await click(screen.getByRole("button", { name: "Generate packet" }));
      expect((await screen.findAllByText(/Generated/)).length).toBeGreaterThan(0);
      const packetText = document.querySelector("pre")?.textContent ?? "";
      expect(packetText).toContain("not a score, performance assessment");
      expect(packetText).toContain("I owned the cut-over plan");
      expect(packetText).not.toContain("Negotiated the vendor contract");

      fireEvent.click(screen.getByLabelText(/Action: I owned the cut-over plan/));
      fireEvent.click(screen.getByLabelText(/Metric: Checkout p99 latency/));
      await click(screen.getByRole("button", { name: "Generate copy-only suggestions" }));
      expect(await screen.findByRole("heading", { name: "Résumé" })).toBeInTheDocument();
      expect(screen.getAllByText(/Checkout p99 latency dropped from 900 ms to 300 ms/).length).toBeGreaterThan(0);
      expect(screen.getByText(/never posts, sends or updates an account/)).toBeInTheDocument();

      const removeLink = screen.getAllByRole("button", { name: "Remove link" })[0];
      removeLink.focus();
      await click(removeLink);
      const cancelRemove = screen.getByRole("button", { name: "Cancel" });
      cancelRemove.focus();
      await click(cancelRemove);
      await vi.waitFor(() => expect(screen.getAllByRole("button", { name: "Remove link" })[0]).toHaveFocus());

      await click(screen.getAllByRole("button", { name: "Remove link" })[0]);
      await click(screen.getByRole("button", { name: "Confirm remove" }));
      expect(await screen.findByText(/Thin: 1 confirmed evidence fact/)).toBeInTheDocument();
      expect(api.snapshot().claims.some((claim) => claim.id === "clm-s1")).toBe(true);
      await vi.waitFor(() => expect(screen.getByRole("heading", { name: "Mentors engineers" })).toHaveFocus());

      const deleteCriterion = screen.getByRole("button", { name: "Delete criterion" });
      deleteCriterion.focus();
      await click(deleteCriterion);
      const cancelDelete = screen.getByRole("button", { name: "Cancel" });
      cancelDelete.focus();
      await click(cancelDelete);
      await vi.waitFor(() => expect(screen.getByRole("button", { name: "Delete criterion" })).toHaveFocus());

      await click(screen.getByRole("button", { name: "Delete criterion" }));
      await click(screen.getByRole("button", { name: "Confirm delete" }));
      expect(await screen.findByText("No criteria yet")).toBeInTheDocument();
      expect(api.snapshot().claims.length).toBeGreaterThan(0);
      expect(window.localStorage.getItem(`${STORAGE_KEY}:promotion`)).toBeNull();
      await vi.waitFor(() => expect(screen.getByRole("heading", { name: "Promotion readiness" })).toHaveFocus());
   });

   it("defaults a new promotion criterion after the highest existing position", async () => {
      mount(sampleGraph(), "fake", false, { promotionEnabled: true });
      await click(await screen.findByRole("tab", { name: /Promotion/ }));

      type(screen.getByLabelText(/^Criterion/), "Mentors engineers");
      type(screen.getByLabelText(/^Level/), "Senior");
      await click(screen.getByRole("button", { name: "Add criterion" }));
      expect(await screen.findByRole("heading", { name: "Mentors engineers" })).toBeInTheDocument();

      await waitFor(() => expect(screen.getByRole("button", { name: "Edit criterion" })).not.toBeDisabled());
      await click(screen.getByRole("button", { name: "Edit criterion" }));
      type(screen.getByLabelText(/^Position/), "4");
      await click(screen.getByRole("button", { name: "Save criterion" }));
      expect(await screen.findByText(/position 4/)).toBeInTheDocument();

      expect(screen.getByLabelText(/^Position/)).toHaveValue("5");
      type(screen.getByLabelText(/^Criterion/), "Sets technical direction");
      type(screen.getByLabelText(/^Level/), "Staff");
      await click(screen.getByRole("button", { name: "Add criterion" }));
      expect(await screen.findByText(/Staff · position 5/)).toBeInTheDocument();
      expect(screen.getByText(/Senior · position 4/)).toBeInTheDocument();
   });

   it("keeps a criterion edit open until its refreshed position arrives", async () => {
      let release = () => {};
      const gate = new Promise<void>((resolve) => {
         release = resolve;
      });
      let delayPromotionRead = false;
      const wrapFetch = (base: typeof fetch): typeof fetch => async (input, init) => {
         const response = await base(input, init);
         if (delayPromotionRead && (init?.method ?? "GET") === "GET" && new URL(String(input)).pathname === "/me/prep/promotion") await gate;
         return response;
      };
      mount(sampleGraph(), "fake", false, { promotionEnabled: true }, wrapFetch);
      await click(await screen.findByRole("tab", { name: /Promotion/ }));

      type(screen.getByLabelText(/^Criterion/), "Mentors engineers");
      type(screen.getByLabelText(/^Level/), "Senior");
      await click(screen.getByRole("button", { name: "Add criterion" }));
      expect(await screen.findByRole("heading", { name: "Mentors engineers" })).toBeInTheDocument();

      await waitFor(() => expect(screen.getByRole("button", { name: "Edit criterion" })).not.toBeDisabled());
      await click(screen.getByRole("button", { name: "Edit criterion" }));
      type(screen.getByLabelText(/^Position/), "4");
      delayPromotionRead = true;
      await click(screen.getByRole("button", { name: "Save criterion" }));

      expect(screen.getByRole("button", { name: "Save criterion" })).toBeDisabled();
      expect(screen.queryByRole("button", { name: "Add criterion" })).toBeNull();
      release();
      expect(await screen.findByText(/position 4/)).toBeInTheDocument();
      expect(screen.getByLabelText(/^Position/)).toHaveValue("5");
   });

   it("clears a generated promotion packet when delete-all changes the graph", async () => {
      mount(sampleGraph(), "fake", false, { promotionEnabled: true });
      await click(await screen.findByRole("tab", { name: /Promotion/ }));

      type(screen.getByLabelText(/^Criterion/), "Mentors engineers");
      type(screen.getByLabelText(/^Level/), "Senior");
      await click(screen.getByRole("button", { name: "Add criterion" }));
      expect(await screen.findByRole("heading", { name: "Mentors engineers" })).toBeInTheDocument();
      type(screen.getByLabelText("Link evidence"), "clm-s1");
      await click(screen.getByRole("button", { name: "Link evidence" }));
      await click(screen.getByRole("button", { name: "Generate packet" }));
      expect(await screen.findByText(/Promotion evidence packet/)).toBeInTheDocument();
      expect(document.querySelector("pre")?.textContent).toContain("I owned the cut-over plan");

      await click(screen.getByRole("tab", { name: "Data" }));
      type(screen.getByLabelText('Type "delete" to confirm'), "delete");
      await click(screen.getByRole("button", { name: "Delete all" }));
      expect(await screen.findByText("Everything in this local preview was deleted.")).toBeInTheDocument();
      expect(document.querySelector("pre")).toBeNull();
      expect(screen.queryByText(/Promotion evidence packet/)).toBeNull();
   });

   it("keeps the promotion tab hidden unless its capability flag is enabled", async () => {
      mount(sampleGraph());
      await screen.findByRole("tab", { name: /Timeline/ });
      expect(screen.queryByRole("tab", { name: /Promotion/ })).toBeNull();
   });

   it("adds a recall card, grades it without storing the outcome, updates rehearsal state, and removes only the card", async () => {
      const api = mount(sampleGraph(), "fake", false, { recallEnabled: true });
      await click(await screen.findByRole("tab", { name: /Recall/ }));

      type(screen.getByLabelText("Story"), "sty-sample-migration");
      await click(screen.getByRole("button", { name: "Add recall card" }));
      expect(await screen.findByRole("heading", { name: "Sample: Migrating checkout off the old queue" })).toBeInTheDocument();
      expect(screen.getByText("Due today")).toBeInTheDocument();
      expect(api.snapshotRecall().cards[0]).toMatchObject({ interval_days: 1, ease: 2.5 });
      expect(api.snapshotRecall().rehearsals[0]).toMatchObject({ rehearsal_count: 0, status: "draft" });

      await click(screen.getByRole("button", { name: "Show story" }));
      expect(screen.getByText("Your story")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Good: next review in 3 days" })).toBeInTheDocument();
      await click(screen.getByRole("button", { name: /Good/ }));
      expect(await screen.findAllByText(/every 3 days/)).not.toHaveLength(0);
      expect(api.snapshotRecall().cards[0]).toMatchObject({ interval_days: 3, ease: 2.5, version: 2 });
      expect(api.snapshotRecall().rehearsals[0]).toMatchObject({ rehearsal_count: 1, version: 2 });
      expect(JSON.stringify(api.snapshotRecall())).not.toContain('"good"');

      type(screen.getByLabelText("Story state"), "ready");
      expect(await screen.findByDisplayValue("Ready")).toBeInTheDocument();
      expect(api.snapshotRecall().rehearsals[0]).toMatchObject({ status: "ready", version: 3 });

      const resetRehearsal = screen.getByRole("button", { name: "Reset rehearsal…" });
      resetRehearsal.focus();
      await click(resetRehearsal);
      let cancel = screen.getByRole("button", { name: "Cancel" });
      cancel.focus();
      await click(cancel);
      await vi.waitFor(() => expect(screen.getByRole("button", { name: "Reset rehearsal…" })).toHaveFocus());

      const removeCard = screen.getByRole("button", { name: "Remove from recall…" });
      removeCard.focus();
      await click(removeCard);
      cancel = screen.getByRole("button", { name: "Cancel" });
      cancel.focus();
      await click(cancel);
      await vi.waitFor(() => expect(screen.getByRole("button", { name: "Remove from recall…" })).toHaveFocus());

      await click(screen.getByRole("button", { name: "Remove from recall…" }));
      await click(screen.getByRole("button", { name: "Remove card" }));
      expect(await screen.findByText("No recall cards yet")).toBeInTheDocument();
      expect(api.snapshotRecall().cards).toEqual([]);
      expect(api.snapshotRecall().rehearsals).toHaveLength(1);
      expect(api.snapshot().stories.some((story) => story.id === "sty-sample-migration")).toBe(true);
      await vi.waitFor(() => expect(screen.getByRole("heading", { name: "Recall practice" })).toHaveFocus());
   });

   it("D1: opens inline ConsentDialog before sending AI data in API mode and never checks consent on load", async () => {
      let accepted = false;
      let consentReads = 0;
      let aiCalls = 0;
      const wrapFetch = (base: typeof fetch): typeof fetch => async (input, init) => {
         const url = new URL(String(input));
         if (url.pathname === "/me/prep/ai/consent") {
            if ((init?.method ?? "GET") === "GET") {
               consentReads += 1;
               return new Response(
                  JSON.stringify({
                     document_id: "privacy-and-ai-use",
                     required_version: "2026-11-01",
                     accepted,
                     accepted_at: accepted ? "2026-12-01T00:00:00Z" : null,
                     withdrawn_at: null,
                     ai_available: true,
                  }),
                  { status: 200, headers: { "Content-Type": "application/json" } },
               );
            }
            if (init?.method === "POST") {
               accepted = true;
               return new Response(
                  JSON.stringify({
                     document_id: "privacy-and-ai-use",
                     required_version: "2026-11-01",
                     accepted: true,
                     accepted_at: "2026-12-01T00:00:00Z",
                     withdrawn_at: null,
                     ai_available: true,
                  }),
                  { status: 200, headers: { "Content-Type": "application/json" } },
               );
            }
         }
         if (url.pathname.endsWith("/ai/capture")) aiCalls += 1;
         return base(input, init);
      };

      mount(sampleGraph(), "api", false, {}, wrapFetch);
      const facts = await screen.findByRole("region", { name: "Facts for Sample: Backend engineer, payments platform" });
      expect(consentReads).toBe(0);

      await click(within(facts).getByText("Paste notes and split them into facts"));
      type(within(facts).getByLabelText("Your notes"), "Reduced p99 checkout latency from 800ms to 190ms.");
      await click(within(facts).getByRole("button", { name: "Suggest facts with AI" }));

      const dialog = await screen.findByRole("dialog");
      expect(aiCalls).toBe(0);
      expect(within(dialog).getByText(/explicitly start a Behavioral AI action/i)).toBeInTheDocument();
      expect(within(dialog).getByText(/Suggested facts and mappings remain unconfirmed/i)).toBeInTheDocument();
      expect(dialog.textContent).not.toMatch(/Draft or Review/i);
      expect(within(dialog).getByRole("link", { name: /Privacy & AI Use page \(version 2026-11-01\)/i })).toHaveAttribute("href", "/privacy");
      await click(within(dialog).getByRole("button", { name: /decline|don't use|cancel/i }));
      expect(aiCalls).toBe(0);
      expect(await screen.findByText(/AI help was not used/i)).toBeInTheDocument();

      await click(within(facts).getByRole("button", { name: "Suggest facts with AI" }));
      const dialog2 = await screen.findByRole("dialog");
      await click(within(dialog2).getByRole("button", { name: /accept|agree|continue/i }));
      expect(await within(facts).findByText(/AI suggestions from your notes/)).toBeInTheDocument();
      expect(aiCalls).toBe(1);
   });

   it("D3 & D4: shows calm Premium locked panels with /pricing links instead of red alerts on ai_not_entitled preloads", async () => {
      const wrapFetch = (base: typeof fetch): typeof fetch => async (input, init) => {
         const url = new URL(String(input));
         if (
            url.pathname === "/me/prep/imports" ||
            url.pathname === "/me/prep/recall" ||
            url.pathname === "/me/prep/promotion" ||
            url.pathname === "/me/prep/practice-sessions" ||
            url.pathname === "/me/prep/check-in"
         ) {
            return new Response(JSON.stringify({ code: "ai_not_entitled" }), { status: 403, headers: { "Content-Type": "application/json" } });
         }
         return base(input, init);
      };

      mount(sampleGraph(), "api", false, {
         importEnabled: true,
         jdFitEnabled: true,
         recallEnabled: true,
         checkInEnabled: true,
         promotionEnabled: true,
         textMockEnabled: true,
      }, wrapFetch);

      await screen.findByRole("tab", { name: /Timeline/ });
      expect(screen.getByRole("tab", { name: /Check-in.*Premium/ })).toBeInTheDocument();
      expect(screen.getByRole("tab", { name: /Recall.*Premium/ })).toBeInTheDocument();
      expect(screen.getByRole("tab", { name: /Promotion.*Premium/ })).toBeInTheDocument();
      expect(screen.queryByRole("tab", { name: /Text mock/ })).not.toBeInTheDocument();

      await click(screen.getByRole("tab", { name: "Data" }));
      // DataPanel import metadata preload returns ai_not_entitled -> calm notice with /pricing link, zero role="alert"
      expect(await screen.findByText(/Résumé and profile import metadata is available on Premium/)).toBeInTheDocument();
      expect(screen.queryAllByRole("alert")).toHaveLength(0);

      // Opening Premium tabs shows calm locked panels with /pricing links and zero role="alert"
      await click(screen.getByRole("tab", { name: /Recall/ }));
      expect(await screen.findByRole("region", { name: "Recall practice requires Premium" })).toBeInTheDocument();
      expect(screen.getByRole("link", { name: "Compare Free and Premium plans" })).toHaveAttribute("href", "/pricing");
      expect(screen.queryAllByRole("alert")).toHaveLength(0);

      await click(screen.getByRole("tab", { name: /Promotion/ }));
      expect(await screen.findByRole("region", { name: "Promotion readiness requires Premium" })).toBeInTheDocument();
      expect(screen.queryAllByRole("alert")).toHaveLength(0);

      await click(screen.getByRole("tab", { name: "Room" }));
      expect(await screen.findByRole("region", { name: "Text mock practice requires Premium" })).toBeInTheDocument();
      const manual = screen.getByRole("region", { name: "Manual preparation" });
      expect(within(manual).getByText(/Manual prep is available on Free/)).toBeInTheDocument();
      await click(within(manual).getByRole("button", { name: "Review stories" }));
      expect(screen.getByRole("tab", { name: "Story map" })).toHaveAttribute("aria-selected", "true");
      expect(screen.queryAllByRole("alert")).toHaveLength(0);

      await click(screen.getByRole("tab", { name: /Check-in/ }));
      expect(await screen.findByRole("region", { name: "Weekly check-in requires Premium" })).toBeInTheDocument();
      expect(screen.queryAllByRole("alert")).toHaveLength(0);
   });

   it("D5: hides all voice and fake-transcript copy in PracticeView when voiceEnabled is false", async () => {
      mount(sampleGraph(), "fake", false, { textMockEnabled: true, voiceEnabled: false });
      await click(await screen.findByRole("tab", { name: "Room" }));
      expect(await screen.findByRole("heading", { name: "Start a mock session" })).toBeInTheDocument();
      expect(document.body.textContent).not.toMatch(/voice|fake transcript|raw audio/i);
      expect(document.body.textContent).not.toMatch(/transcripts stay readable/i);
      expect(screen.getByText(/privacy export and deletion stay available on Free/i)).toBeInTheDocument();

      await click(screen.getByRole("button", { name: "Start session" }));
      expect(await screen.findByLabelText(/^Your answer/)).toBeInTheDocument();
      expect(document.body.textContent).not.toMatch(/voice|fake transcript|raw audio/i);
   });

   it("D7: updates provenance label from 'not yet yours' to confirmed wording after confirming an imported fact", async () => {
      mount(sampleGraph(), "fake", false, { importEnabled: true });
      const facts = await screen.findByRole("region", { name: "Facts for Sample: Backend engineer, payments platform" });
      await click(within(facts).getByText("Import résumé or profile text"));
      const form = within(facts).getByRole("form", { name: "Import text into Sample: Backend engineer, payments platform" });
      type(within(form).getByLabelText(/^Pasted résumé or profile text/), "I led migration project CODEXXYZ. Delivery improved by 40% after CODEXXYZ ended.");
      await click(within(form).getByRole("button", { name: "Extract facts to review" }));

      expect((await within(facts).findAllByText("Imported, not yet yours")).length).toBeGreaterThan(0);
      const confirmButtons = within(facts).getAllByRole("button", { name: /^Confirm/ });
      await click(confirmButtons[confirmButtons.length - 1]);
      expect(await within(facts).findByText("Imported from your text, confirmed")).toBeInTheDocument();
   });

   it("prevents duplicate import requests on rapid double-click while consent check is pending", async () => {
      let releaseConsent = () => {};
      const consentGate = new Promise<void>((resolve) => {
         releaseConsent = resolve;
      });
      let importPosts = 0;
      const wrapFetch = (base: typeof fetch): typeof fetch => async (input, init) => {
         const url = new URL(String(input));
         if (url.pathname === "/me/prep/ai/consent" && (init?.method ?? "GET") === "GET") {
            await consentGate;
            return new Response(
               JSON.stringify({
                  document_id: "privacy-and-ai-use",
                  required_version: "2026-11-01",
                  accepted: true,
                  accepted_at: "2026-12-01T00:00:00Z",
                  withdrawn_at: null,
                  ai_available: true,
               }),
               { status: 200, headers: { "Content-Type": "application/json" } },
            );
         }
         if (url.pathname === "/me/prep/imports" && init?.method === "POST") importPosts += 1;
         return base(input, init);
      };

      mount(sampleGraph(), "api", false, { importEnabled: true }, wrapFetch);
      const facts = await screen.findByRole("region", { name: "Facts for Sample: Backend engineer, payments platform" });
      await click(within(facts).getByText("Import résumé or profile text"));
      const form = within(facts).getByRole("form", { name: "Import text into Sample: Backend engineer, payments platform" });
      type(within(form).getByLabelText(/^Pasted résumé or profile text/), "I led migration project CODEXXYZ. Delivery improved by 40% after CODEXXYZ ended.");
      const button = within(form).getByRole("button", { name: "Extract facts to review" });

      fireEvent.click(button);
      fireEvent.click(button);
      expect(button).toBeDisabled();
      releaseConsent();

      expect(await screen.findByText(/2 facts added as unconfirmed/)).toBeInTheDocument();
      expect(importPosts).toBe(1);
   });

   it("D1: opens Behavioral consent dialog when ai_available is false and lets the action enforce availability", async () => {
      let accepted = false;
      let aiCalls = 0;
      const wrapFetch = (base: typeof fetch): typeof fetch => async (input, init) => {
         const url = new URL(String(input));
         if (url.pathname === "/me/prep/ai/consent") {
            if (init?.method === "POST") accepted = true;
            return new Response(
               JSON.stringify({
                  document_id: "privacy-and-ai-use",
                  required_version: "2026-11-01",
                  accepted,
                  accepted_at: accepted ? "2026-12-01T00:00:00Z" : null,
                  withdrawn_at: null,
                  ai_available: false,
               }),
               { status: 200, headers: { "Content-Type": "application/json" } },
            );
         }
         if (url.pathname === "/me/prep/ai/capture") {
            aiCalls += 1;
            return new Response(JSON.stringify({ code: "ai_unavailable" }), {
               status: 503,
               headers: { "Content-Type": "application/json" },
            });
         }
         return base(input, init);
      };

      mount(sampleGraph(), "api", false, {}, wrapFetch);
      const facts = await screen.findByRole("region", { name: "Facts for Sample: Backend engineer, payments platform" });
      await click(within(facts).getByText("Paste notes and split them into facts"));
      type(within(facts).getByLabelText("Your notes"), "Reduced p99 checkout latency from 800ms to 190ms.");
      await click(within(facts).getByRole("button", { name: "Suggest facts with AI" }));

      const dialog = await screen.findByRole("dialog");
      expect(aiCalls).toBe(0);
      await click(within(dialog).getByRole("button", { name: /accept and continue/i }));
      expect(await screen.findByText(/AI help is unavailable/i)).toBeInTheDocument();
      expect(aiCalls).toBe(1);
   });

   it("D1: fails closed when required_version is null without opening dialog or calling AI", async () => {
      let aiCalls = 0;
      const wrapFetch = (base: typeof fetch): typeof fetch => async (input, init) => {
         const url = new URL(String(input));
         if (url.pathname === "/me/prep/ai/consent") {
            return new Response(
               JSON.stringify({
                  document_id: "privacy-and-ai-use",
                  required_version: null,
                  accepted: false,
                  accepted_at: null,
                  withdrawn_at: null,
                  ai_available: true,
               }),
               { status: 200, headers: { "Content-Type": "application/json" } },
            );
         }
         if (url.pathname === "/me/prep/ai/capture") aiCalls += 1;
         return base(input, init);
      };

      mount(sampleGraph(), "api", false, {}, wrapFetch);
      const facts = await screen.findByRole("region", { name: "Facts for Sample: Backend engineer, payments platform" });
      await click(within(facts).getByText("Paste notes and split them into facts"));
      type(within(facts).getByLabelText("Your notes"), "Reduced p99 checkout latency from 800ms to 190ms.");
      await click(within(facts).getByRole("button", { name: "Suggest facts with AI" }));

      expect(await screen.findByText(/AI help is not available right now/i)).toBeInTheDocument();
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      expect(aiCalls).toBe(0);
   });

});
