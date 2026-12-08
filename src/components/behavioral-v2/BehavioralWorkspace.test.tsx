import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { GENERAL_COMPETENCIES } from "@/lib/behavioral-v2/competencies";
import { createFakeBehavioralApi } from "@/lib/behavioral-v2/fake";
import { sampleGraph } from "@/lib/behavioral-v2/fixture";
import type { Graph, QuestionOption } from "@/lib/behavioral-v2/types";
import { BehavioralWorkspace } from "./BehavioralWorkspace";

vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({ auth: { getSession: async () => ({ data: { session: null } }) } }) }));

const competencies = [...GENERAL_COMPETENCIES, { framework: "amazon_lp" as const, id: "alp-ownership", label: "Ownership" }];
const questions: QuestionOption[] = [
   { framework: "amazon_lp", competency_id: "alp-ownership", content_id: "lesson.amazon-leadership-principles", question_id: "alp-ownership-01", snapshot: "Tell me about a time you took on something outside your role." },
];

function mount(initial?: Graph, source: "fake" | "api" = "fake", jdFitEnabled = false) {
   const api = createFakeBehavioralApi({ initial });
   render(
      <BehavioralWorkspace
         source={source}
         apiUrl="http://fake.local"
         competencies={competencies}
         questions={questions}
         jdFitEnabled={jdFitEnabled}
         fetch={api.fetch}
         getAccessToken={async () => "t"}
      />,
   );
   return api;
}
const click = async (el: HTMLElement) => act(async () => void fireEvent.click(el));
const type = (el: HTMLElement, value: string) => fireEvent.change(el, { target: { value } });

describe("BehavioralWorkspace (Level 1 slice over the fake)", () => {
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
      await click(await screen.findByRole("tab", { name: /Readiness/ }));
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

      await click(screen.getByRole("tab", { name: /Readiness/ }));
      expect(screen.getByText(/1 covered · 0 thin · 13 gaps/)).toBeInTheDocument();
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

      await click(screen.getByRole("tab", { name: /Readiness/ }));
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
      fireEvent.keyDown(map, { key: "End" });
      expect(screen.getByRole("tab", { name: /Readiness/ })).toHaveFocus();
      expect(window.location.search).toBe("?view=readiness");
   });

   it("against the API: export and delete-all go to the Prepare data page; journal recovery is visibly disabled", async () => {
      mount(sampleGraph(), "api");
      expect(await screen.findByRole("link", { name: "your preparation data" })).toHaveAttribute("href", "/prepare/data");
      expect(screen.queryByRole("button", { name: "Delete all" })).toBeNull();
      expect(screen.queryByRole("button", { name: /Deletion journal/i })).toBeNull();
      expect(screen.getByText(/deletion journal keeps it deleted/)).toHaveTextContent(/not running yet.*nothing for you to do here/);
      expect(screen.queryByRole("button", { name: "Reset sample" })).toBeNull();
   });

   it("deletes everything on the fake after typed confirmation", async () => {
      const api = mount(sampleGraph());
      const button = await screen.findByRole("button", { name: "Delete all" });
      expect(button).toBeDisabled();
      type(screen.getByLabelText(/Type "delete" to confirm/), "delete");
      await click(button);
      expect(api.snapshot().experiences).toEqual([]);
      expect(await screen.findByText(/No experiences yet/)).toBeInTheDocument();
   });

   it("checks pasted job text against confirmed stories without storing the input", async () => {
      const api = mount(sampleGraph(), "fake", true);
      await click(await screen.findByRole("tab", { name: /Readiness/ }));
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
      await click(await screen.findByRole("tab", { name: /Readiness/ }));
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
});
