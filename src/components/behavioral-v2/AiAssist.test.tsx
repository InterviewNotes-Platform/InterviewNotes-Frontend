import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import contract from "@/lib/behavioral-v2/ai-contract-sample.json";
import { GENERAL_COMPETENCIES } from "@/lib/behavioral-v2/competencies";
import { createFakeBehavioralApi, type FakeApiOptions } from "@/lib/behavioral-v2/fake";
import { sampleGraph } from "@/lib/behavioral-v2/fixture";
import { EMPTY_GRAPH } from "@/lib/behavioral-v2/derive";
import { BehavioralWorkspace } from "./BehavioralWorkspace";

vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({ auth: { getSession: async () => ({ data: { session: null } }) } }) }));

const NOTES = contract.success.capture.request.body.text;
const click = async (el: HTMLElement) => act(async () => void fireEvent.click(el));
const type = (el: HTMLElement, value: string) => fireEvent.change(el, { target: { value } });

function mount(options: FakeApiOptions = {}) {
   const api = createFakeBehavioralApi(options);
   const calls: string[] = [];
   const fetch: typeof globalThis.fetch = (input, init) => {
      calls.push(String(input));
      return api.fetch(input, init);
   };
   render(<BehavioralWorkspace source="fake" apiUrl="http://fake.local" competencies={GENERAL_COMPETENCIES} questions={[]} fetch={fetch} getAccessToken={async () => "t"} />);
   return { api, calls };
}

async function oneExperience() {
   await click(await screen.findByRole("button", { name: "Add an experience" }));
   const form = screen.getByRole("form", { name: "Add an experience" });
   type(within(form).getByLabelText(/^Title/), "Billing ledger migration");
   type(within(form).getByLabelText(/^Started/), "2024-03");
   await click(within(form).getByRole("button", { name: "Add to timeline" }));
   fireEvent.click(await screen.findByText("Paste notes and split them into facts"));
   type(screen.getByLabelText("Your notes"), NOTES);
}

describe("Behavioral AI assists over the in-browser fake (no network, no provider)", () => {
   it("capture: suggests on request, saves only ticked suggestions as unconfirmed ai_capture facts with excerpts", async () => {
      const { api, calls } = mount({ initial: structuredClone(EMPTY_GRAPH) });
      await oneExperience();
      expect(calls.some((u) => u.includes("/ai/"))).toBe(false);

      await click(screen.getByRole("button", { name: "Suggest facts with AI" }));
      const panel = screen.getByRole("region", { name: "AI suggestions from your notes" });
      const boxes = within(panel).getAllByRole("checkbox");
      expect(boxes).toHaveLength(3);
      expect(boxes.every((b) => !(b as HTMLInputElement).checked)).toBe(true);
      expect(api.snapshot().claims).toHaveLength(0);
      expect(within(panel).getByRole("button", { name: /Save\s+selected as unconfirmed/ })).toBeDisabled();

      await click(boxes[0]);
      await click(boxes[2]);
      await click(within(panel).getByRole("button", { name: "Save 2 selected as unconfirmed" }));
      expect(await screen.findByText(/2 AI suggestions saved as unconfirmed/)).toBeInTheDocument();
      // The focus is product-scheduled a macrotask after the save settles; the assertion already polls for
      // it, but the library's one-second default ceiling is calibrated to a quiet machine — under the full
      // suite the task can be starved past it. The ceiling is generous, the poll still ends the moment the
      // focus lands, and the assertion itself is unchanged.
      await waitFor(() => expect(screen.getByRole("button", { name: "Suggest facts with AI" })).toHaveFocus(), { timeout: 10_000 });
      const saved = api.snapshot().claims;
      expect(saved).toHaveLength(2);
      expect(saved.every((c) => c.status === "suggested" && c.provenance === "ai_capture" && c.source_excerpt === c.text)).toBe(true);
      expect(saved.map((c) => c.kind)).toEqual(["action", "metric"]);
      expect(screen.getAllByText("AI suggestion, not yet yours")).toHaveLength(2);

      await click(screen.getByRole("button", { name: "Confirm: Reconciliation errors dropped from 40 to 3 per week." }));
      expect(api.snapshot().claims.find((c) => c.kind === "metric")).toMatchObject({ status: "confirmed", provenance: "ai_capture" });
   });

   it("capture: posts the server-issued attestation back with the exact saved suggestion", async () => {
      const api = createFakeBehavioralApi({ initial: structuredClone(EMPTY_GRAPH) });
      const posts: Record<string, unknown>[] = [];
      const fetch: typeof globalThis.fetch = async (input, init) => {
         const response = await api.fetch(input, init);
         if (String(input).includes("/ai/capture")) {
            const body = await response.clone().json() as { result: { claims: Record<string, unknown>[] } };
            body.result.claims = body.result.claims.map((claim, index) => ({ ...claim, attestation: `attest-${index}` }));
            return new Response(JSON.stringify(body), { status: response.status, headers: response.headers });
         }
         if (String(input).includes("/claims") && init?.method === "POST") posts.push(JSON.parse(String(init.body)));
         return response;
      };
      render(<BehavioralWorkspace source="fake" apiUrl="http://fake.local" competencies={GENERAL_COMPETENCIES} questions={[]} fetch={fetch} getAccessToken={async () => "t"} />);
      await oneExperience();

      await click(screen.getByRole("button", { name: "Suggest facts with AI" }));
      const panel = screen.getByRole("region", { name: "AI suggestions from your notes" });
      await click(within(panel).getAllByRole("checkbox")[0]);
      await click(within(panel).getByRole("button", { name: "Save 1 selected as unconfirmed" }));
      await screen.findByText(/1 AI suggestion saved as unconfirmed/);
      expect(posts[0]).toMatchObject({ provenance: "ai_capture", attestation: "attest-0" });
   });

   it("capture: shows missing prompts, and AI is off for confidential notes", async () => {
      mount({ initial: structuredClone(EMPTY_GRAPH) });
      await oneExperience();
      type(screen.getByLabelText("Your notes"), "Ran the weekly planning meeting.");
      await click(screen.getByRole("button", { name: "Suggest facts with AI" }));
      expect(screen.getByText("What changed because of this work, and how do you know?")).toBeInTheDocument();
      fireEvent.click(screen.getByLabelText("These notes are confidential"));
      expect(screen.getByRole("button", { name: "Suggest facts with AI" })).toBeDisabled();
      expect(screen.getByText("AI help is off for confidential notes.")).toBeInTheDocument();
   });

   it("capture: copy names the experience metadata, and confidential notes withdraw unsaved suggestions", async () => {
      const { api } = mount({ initial: structuredClone(EMPTY_GRAPH) });
      await oneExperience();
      expect(screen.getByText(/Sends the notes above with this experience's title and organization/)).toBeInTheDocument();
      await click(screen.getByRole("button", { name: "Suggest facts with AI" }));
      const panel = screen.getByRole("region", { name: "AI suggestions from your notes" });
      await click(within(panel).getAllByRole("checkbox")[0]);

      fireEvent.click(screen.getByLabelText("These notes are confidential"));
      expect(screen.queryByRole("region", { name: "AI suggestions from your notes" })).toBeNull();
      expect(screen.queryByRole("button", { name: /Save\s+selected as unconfirmed/ })).toBeNull();
      expect(api.snapshot().claims).toHaveLength(0);
   });

   it("story draft: cancel is available without confirmed facts", async () => {
      mount({ initial: structuredClone(EMPTY_GRAPH) });
      await click(await screen.findByRole("tab", { name: /Story map/ }));
      await click(screen.getByRole("button", { name: "Draft with AI" }));
      const empty = screen.getByRole("region", { name: "Draft a story with AI" });
      expect(within(empty).getByText(/Confirm at least one fact/)).toBeInTheDocument();
      await click(within(empty).getByRole("button", { name: "Cancel" }));
      expect(screen.queryByRole("region", { name: "Draft a story with AI" })).toBeNull();
   });

   it("story draft: cancelling keeps unsaved edits in the selected story", async () => {
      mount({ initial: sampleGraph() });
      await click(await screen.findByRole("tab", { name: /Story map/ }));
      await click(screen.getByRole("button", { name: /Sample: Migrating checkout/ }));
      fireEvent.click(screen.getByText("Write the story"));
      type(screen.getByLabelText("Situation"), "Edited but not saved yet.");

      await click(screen.getByRole("button", { name: "Draft with AI" }));
      const panel = screen.getByRole("region", { name: "Draft a story with AI" });
      await click(within(panel).getByRole("button", { name: "Cancel" }));
      expect(screen.getByLabelText("Situation")).toHaveValue("Edited but not saved yet.");
   });

   it.each([
      ["ai_consent_required", 403, { detail: "AI consent required", code: "ai_consent_required", document_id: "privacy-and-ai-use", required_version: "v1" }, /needs your consent first, so nothing was sent/],
      ["ai_unavailable", 503, { detail: "AI is unavailable", code: "ai_unavailable" }, /AI help is unavailable/],
      ["ai_quota_exhausted", 429, { detail: "AI quota exhausted", code: "ai_quota_exhausted", window: "day", resets_at: "2026-12-05T00:00:00Z" }, /used today's AI help/],
      ["ai_busy", 429, { detail: "AI is busy", code: "ai_busy" }, /AI help is busy/],
      ["ai_disabled", 403, { detail: "AI is disabled", code: "ai_disabled" }, /isn't available for your account/],
      ["ai_input_too_large", 413, { detail: "AI input too large", code: "ai_input_too_large" }, /too long for AI help/],
   ])("shows %s as a visible state and saves nothing", async (_code, status, body, message) => {
      const { api } = mount({ initial: structuredClone(EMPTY_GRAPH), aiFailure: () => ({ status, body }) });
      await oneExperience();
      await click(screen.getByRole("button", { name: "Suggest facts with AI" }));
      expect(screen.getByRole("alert")).toHaveTextContent(message);
      expect(screen.getByRole("alert")).toHaveTextContent(/Nothing was saved/);
      expect(api.snapshot().claims).toHaveLength(0);
   });

   it("story draft: confirmed, non-confidential facts only; preview until saved, then P7 story plus graph link", async () => {
      const { api } = mount({ initial: sampleGraph() });
      await click(await screen.findByRole("tab", { name: /Story map/ }));
      await click(screen.getByRole("button", { name: "Draft with AI" }));
      const panel = screen.getByRole("region", { name: "Draft a story with AI" });
      const offered = within(panel).getAllByRole("checkbox").map((b) => b.closest("label")?.textContent);
      expect(offered).toEqual(["I owned the cut-over plan and ran the dual-write rollout.", "Checkout p99 latency dropped from 900 ms to 300 ms."]);
      const before = api.snapshot().stories.length;

      await click(within(panel).getByLabelText(/Checkout p99/));
      await click(within(panel).getByRole("button", { name: "Preview draft" }));
      expect(within(panel).getByText("Preview, not saved")).toBeInTheDocument();
      expect(within(panel).getAllByText("Missing: no fact covers this yet.")).toHaveLength(3);
      expect(within(panel).getByText("No fact covers the situation yet.")).toBeInTheDocument();
      expect(api.snapshot().stories).toHaveLength(before);

      await click(within(panel).getByRole("button", { name: "Save as story" }));
      const graph = api.snapshot();
      const story = graph.stories.at(-1)!;
      expect(graph.stories).toHaveLength(before + 1);
      expect(story).toMatchObject({ title: "Checkout p99 latency dropped from 900 ms to 300 ms.", framework: "star", fields: { result: "Checkout p99 latency dropped from 900 ms to 300 ms." } });
      expect(graph.story_claims.filter((l) => l.story_id === story.id).map((l) => l.claim_id)).toEqual(["clm-s2"]);
      expect(graph.story_experiences.filter((l) => l.story_id === story.id).map((l) => l.experience_id)).toEqual(["exp-sample-migration"]);
   });

   it("mapping: posts the server-issued attestation back with each saved suggestion", async () => {
      const api = createFakeBehavioralApi({ initial: sampleGraph() });
      const posts: Record<string, unknown>[] = [];
      const fetch: typeof globalThis.fetch = async (input, init) => {
         const response = await api.fetch(input, init);
         if (String(input).includes("/ai/map-competencies")) {
            const body = (await response.clone().json()) as { result: { mappings: Record<string, unknown>[] } };
            body.result.mappings = body.result.mappings.map((mapping, index) => ({ ...mapping, attestation: `map-attest-${index}` }));
            return new Response(JSON.stringify(body), { status: response.status, headers: response.headers });
         }
         if (String(input).includes("/mappings") && init?.method === "POST") posts.push(JSON.parse(String(init.body)));
         return response;
      };
      render(<BehavioralWorkspace source="fake" apiUrl="http://fake.local" competencies={GENERAL_COMPETENCIES} questions={[]} fetch={fetch} getAccessToken={async () => "t"} />);
      await click(await screen.findByRole("tab", { name: /Story map/ }));
      await click(screen.getByRole("button", { name: "Draft with AI" }));
      const panel = screen.getByRole("region", { name: "Draft a story with AI" });
      for (const b of within(panel).getAllByRole("checkbox")) await click(b);
      await click(within(panel).getByRole("button", { name: "Preview draft" }));
      await click(within(panel).getByRole("button", { name: "Save as story" }));

      await click(await screen.findByRole("button", { name: "Suggest mappings with AI" }));
      await screen.findByText(/Accept or dismiss each one/);
      expect(posts[0]).toMatchObject({ origin: "suggested", competency_id: "ownership", attestation: "map-attest-0" });
   });

   it("mapping: suggestions are saved unaccepted with a rationale, never counted until accepted; dismiss deletes", async () => {
      const { api } = mount({ initial: sampleGraph() });
      await click(await screen.findByRole("tab", { name: /Story map/ }));
      await click(screen.getByRole("button", { name: "Draft with AI" }));
      const panel = screen.getByRole("region", { name: "Draft a story with AI" });
      for (const b of within(panel).getAllByRole("checkbox")) await click(b);
      await click(within(panel).getByRole("button", { name: "Preview draft" }));
      await click(within(panel).getByRole("button", { name: "Save as story" }));
      const id = api.snapshot().stories.at(-1)!.id;

      await click(await screen.findByRole("button", { name: "Suggest mappings with AI" }));
      const mine = () => api.snapshot().mappings.filter((m) => m.story_id === id);
      expect(mine()).toEqual([expect.objectContaining({ competency_id: "ownership", origin: "suggested", accepted: false, strength: "primary" })]);
      expect(screen.getByText('Why: A fact says "owned".')).toBeInTheDocument();
      const current = () => within(screen.getByRole("list", { name: "Stories" })).getAllByRole("button").find((b) => b.getAttribute("aria-current") === "true")!;
      expect(current()).toHaveTextContent(/0 mapped/);

      await click(screen.getByRole("button", { name: /Accept mapping: Ownership/ }));
      expect(mine()).toEqual([expect.objectContaining({ accepted: true, origin: "suggested" })]);
      expect(current()).toHaveTextContent(/1 mapped/);
      await click(screen.getByRole("button", { name: /Remove mapping: Ownership/ }));
      expect(mine()).toEqual([]);
   });
});
