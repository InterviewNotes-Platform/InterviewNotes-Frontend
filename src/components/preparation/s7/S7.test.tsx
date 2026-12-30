import type { ComponentProps } from "react";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("next/link", async () => {
   const { createElement } = await import("react");
   return { default: ({ prefetch, ...props }: ComponentProps<"a"> & { prefetch?: boolean }) => createElement("a", { "data-prefetch": String(prefetch), ...props }) };
});

const session = vi.hoisted(() => ({ signedIn: true }));
vi.mock("@/lib/supabase/client", () => ({
   createClient: () => ({
      auth: {
         getSession: () => Promise.resolve({ data: { session: session.signedIn ? { user: { id: "tester" } } : null }, error: null }),
         onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
      },
   }),
}));

import { fixturePreparationRepository, FIXTURE_NEXT_PROBLEMS, FIXTURE_PROGRESS } from "@/lib/preparation/fixture";
import type { EvidenceSummary, NextProblemItem, NextProblems, PrepProgress, SkillLabelRow } from "@/lib/preparation/types";
import { PreparationReadError } from "@/lib/preparation/real-client";
import { createPracticeClient } from "@/lib/practice-workspace/client";
import { createFakePracticeApi } from "@/lib/practice-workspace/fakeApi";
import { installFakeAttempts } from "@/lib/practice-workspace/fakeAttempts";
import { PRACTICE_TERMS_VERSION } from "@/lib/practice-terms";
import { S7NextUp } from "./S7NextUp";
import { S7Topics } from "./S7Topics";
import { StartPracticeControl } from "./StartPracticeControl";
import { S7_HANDOFF_KEY } from "./presentation";

const API = "https://api.example.test";
const CONTENT = "problem.llm-attribute-extraction-pipeline";

function cloneProgress(): PrepProgress {
   return JSON.parse(JSON.stringify(FIXTURE_PROGRESS)) as PrepProgress;
}

function cloneNext(): NextProblems {
   return JSON.parse(JSON.stringify(FIXTURE_NEXT_PROBLEMS)) as NextProblems;
}

function evidence(overrides: Partial<EvidenceSummary> = {}): EvidenceSummary {
   return { state: "not_enough_evidence", observation_count: 0, positive_count: 0, negative_count: 0, unclear_count: 0, inputs: [], ...overrides };
}

function skillRow(label: string, state: SkillLabelRow["state"], inputs: EvidenceSummary["inputs"] = []): SkillLabelRow {
   return { label, ...evidence({ state, observation_count: state === "not_enough_evidence" ? 0 : 2, positive_count: state === "observed_no_weak_signal" ? 2 : 0, negative_count: state === "weak" ? 1 : 0, inputs }), last_observed_at: null };
}

function item(rank: number, title: string, reasons: NextProblemItem["reasons"], access = "free"): NextProblemItem {
   return {
      rank,
      resource: { kind: "catalog_item", id: rank === 1 ? CONTENT : `problem.synthetic-${rank}`, schema_version: "in.prep-resource/1" },
      title,
      category: rank === 3 ? "ml_system_design" : rank === 4 ? "low_level_design" : "system_design",
      difficulty: rank === 2 ? null : "medium",
      access,
      reasons,
      evidence_inputs: [],
   };
}

beforeEach(() => {
   push.mockReset();
   window.sessionStorage.clear();
   vi.stubEnv("NEXT_PUBLIC_PRACTICE_ENABLED", "true");
});
afterEach(() => vi.unstubAllEnvs());

describe("S7 Next up", () => {
   it("uses the approved reason map, server order, exact category metadata and the small Premium tag", async () => {
      const repository = fixturePreparationRepository();
      const next = cloneNext();
      next.items = [
         item(1, "Synthetic first", [
            { code: "weak_dimension_evidence", label: "problem_framing" },
            { code: "mistake_revision_due" },
            { code: "category_balance" },
            { code: "interview_date_proximity" },
            { code: "low_self_reported_confidence" },
            { code: "unattempted_in_current_track" },
         ], "premium"),
         item(2, "Synthetic second", [{ code: "category_balance" }]),
      ];
      repository.readNextProblems = async () => next;
      render(<S7NextUp repository={repository} />);
      expect(await screen.findByText("Synthetic first")).toBeTruthy();
      expect(screen.getAllByText("Framing").length).toBeGreaterThan(0);
      expect(screen.getByRole("button", { name: "Framing: Needs work" })).toBeTruthy();
      for (const text of ["Mistake to revisit", "Less practised kind", "Interview soon", "You felt unsure", "New in your Track"]) expect(screen.getAllByText(text).length).toBeGreaterThan(0);
      expect(screen.getByText("System design · Medium")).toBeTruthy();
      expect(screen.getByText("Premium")).toBeTruthy();
      expect(screen.getByText("Synthetic second")).toBeTruthy();
      expect(screen.queryByText("best for you", { exact: false })).toBeNull();
   });

   it("shows an additive future category as its exact machine value rather than hiding or renaming it", async () => {
      const repository = fixturePreparationRepository();
      const next = cloneNext();
      next.items = [item(1, "Synthetic future category", [])];
      next.items[0].category = "future_category";
      repository.readNextProblems = async () => next;
      render(<S7NextUp repository={repository} />);
      expect(await screen.findByText("future_category · Medium")).toBeTruthy();
      expect(screen.queryByText("Future category")).toBeNull();
   });

   it("uses the exact no-reason fallback from has_practice_attempt without deriving first use from the 90-day read", async () => {
      const repository = fixturePreparationRepository();
      const next = cloneNext();
      next.has_practice_attempt = false;
      next.items = [item(1, "Synthetic first", [])];
      repository.readNextProblems = async () => next;
      const first = render(<S7NextUp repository={repository} />);
      expect(await screen.findByText("No practice yet, so any start is good.")).toBeTruthy();
      first.unmount();
      next.has_practice_attempt = true;
      render(<S7NextUp repository={repository} />);
      expect(await screen.findByText("Not enough evidence yet, so any start is good.")).toBeTruthy();
   });

   it("keeps a failed topic-evidence read independent from the next-Problems read and retries only that read", async () => {
      const repository = fixturePreparationRepository();
      let progressReads = 0;
      const realProgress = repository.readProgress.bind(repository);
      repository.readProgress = async () => {
         progressReads += 1;
         if (progressReads === 1) throw new Error("synthetic failure");
         return realProgress();
      };
      render(<S7NextUp repository={repository} />);
      expect(await screen.findByText("Synthetic fixture problem: rate limiter")).toBeTruthy();
      expect(screen.getByText(/Your topic evidence could not be read right now/)).toBeTruthy();
      fireEvent.click(screen.getAllByRole("button", { name: "Try again" })[0]);
      await waitFor(() => expect(progressReads).toBe(2));
      expect(screen.getByText("Synthetic fixture problem: rate limiter")).toBeTruthy();
   });

   it("a failed next read says so without blanking the screen and offers retry", async () => {
      const repository = fixturePreparationRepository();
      let reads = 0;
      const real = repository.readNextProblems.bind(repository);
      repository.readNextProblems = async (options) => {
         reads += 1;
         if (reads === 1) throw new PreparationReadError("synthetic failure");
         return real(options);
      };
      render(<S7NextUp repository={repository} />);
      expect(await screen.findByText("Couldn’t load this")).toBeTruthy();
      expect(screen.getByText("Your work is safe.")).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: "Try again" }));
      expect(await screen.findByText("Synthetic fixture problem: rate limiter")).toBeTruthy();
   });

   it("a weak-skill chip uses a private one-time client handoff to Progress, never a topic URL", async () => {
      render(<S7NextUp repository={fixturePreparationRepository()} />);
      fireEvent.click((await screen.findAllByRole("button", { name: /^Architecture/ }))[0]);
      expect(window.sessionStorage.getItem(S7_HANDOFF_KEY)).toBe("architecture");
      expect(push).toHaveBeenCalledWith("/progress");
   });
});

describe("S7 topic overview and one-topic views", () => {
   it("brings a Home handoff topic into view before focusing it", async () => {
      const scroll = vi.fn(function scrollIntoView(this: Element) {});
      const original = Element.prototype.scrollIntoView;
      Element.prototype.scrollIntoView = scroll;
      try {
         window.sessionStorage.setItem(S7_HANDOFF_KEY, "architecture");
         render(<S7Topics repository={fixturePreparationRepository()} />);
         const heading = await screen.findByRole("heading", { name: "Architecture" });
         await waitFor(() => expect(scroll.mock.instances[0]).toBe(heading.closest("[data-s7-topics]")));
         expect(document.activeElement).toBe(heading);
      } finally {
         Element.prototype.scrollIntoView = original;
      }
   });

   it("renders exactly the returned skill rows in order with approved labels and exact state wording", async () => {
      const repository = fixturePreparationRepository();
      const progress = cloneProgress();
      progress.skill_labels = [skillRow("problem_framing", "weak"), skillRow("communication_and_structure", "observed_no_weak_signal"), skillRow("unknown_future_dimension", "not_enough_evidence")];
      repository.readProgress = async () => progress;
      render(<S7Topics repository={repository} />);
      expect(await screen.findByText("Framing")).toBeTruthy();
      expect(screen.getByText("Explaining")).toBeTruthy();
      expect(screen.getByText("unknown_future_dimension")).toBeTruthy();
      expect(screen.getAllByText("Needs work").length).toBeGreaterThan(0);
      expect(screen.getAllByText("Nothing flagged").length).toBeGreaterThan(0);
      expect(screen.getAllByText("Too early to say").length).toBeGreaterThan(0);
      const labels = screen.getAllByRole("button").map((node) => node.getAttribute("aria-label") ?? node.textContent ?? "");
      expect(labels.findIndex((text) => text.startsWith("Framing:"))).toBeGreaterThanOrEqual(0);
      expect(labels.findIndex((text) => text.startsWith("Framing:"))).toBeLessThan(labels.findIndex((text) => text.startsWith("Explaining:")));
      expect(labels.findIndex((text) => text.startsWith("Explaining:"))).toBeLessThan(labels.findIndex((text) => text.startsWith("unknown_future_dimension:")));
   });

   it("still renders owner topic-note rows when no skill topics have evidence yet", async () => {
      const repository = fixturePreparationRepository();
      const progress = cloneProgress();
      progress.skill_labels = [];
      repository.readProgress = async () => progress;
      render(<S7Topics repository={repository} />);
      expect(await screen.findByText("No topics yet")).toBeTruthy();
      expect(screen.getByText("They appear after you practise.")).toBeTruthy();
      expect(screen.getByText("From your own notes")).toBeTruthy();
      expect(screen.getByText("caching")).toBeTruthy();
   });

   it("opens the exact skill topic, keeps AI review and self-review rows separate and counts negative input observations only", async () => {
      const repository = fixturePreparationRepository();
      const progress = cloneProgress();
      progress.skill_labels = [
         skillRow("architecture", "weak", [
            { kind: "final_evaluation", observation_count: 2, positive_count: 1, negative_count: 2, unclear_count: 3, self_reported: false, server_execution: "not_applicable" },
            { kind: "practice_self_review", observation_count: 1, positive_count: 0, negative_count: 1, unclear_count: 2, self_reported: false, server_execution: "not_applicable" },
         ]),
      ];
      repository.readProgress = async () => progress;
      render(<S7Topics repository={repository} />);
      fireEvent.click(await screen.findByRole("button", { name: /Architecture: Needs work/ }));
      expect(await screen.findByText("Where it showed")).toBeTruthy();
      expect(screen.getByText("AI review")).toBeTruthy();
      expect(screen.getByText("You marked")).toBeTruthy();
      expect(screen.getByText("Flagged in 2 practices")).toBeTruthy();
      expect(screen.getByText("Flagged in 1 practice")).toBeTruthy();
      expect(screen.getByText("Last 90 days")).toBeTruthy();
   });

   it("does not treat a missing input family as negative evidence", async () => {
      const repository = fixturePreparationRepository();
      const progress = cloneProgress();
      progress.skill_labels = [
         skillRow("architecture", "observed_no_weak_signal", [
            { kind: "final_evaluation", observation_count: 2, positive_count: 2, negative_count: 0, unclear_count: 0, self_reported: false, server_execution: "not_applicable" },
         ]),
      ];
      repository.readProgress = async () => progress;
      render(<S7Topics repository={repository} />);
      fireEvent.click(await screen.findByRole("button", { name: /Architecture: Nothing flagged/ }));
      expect(await screen.findByText("AI review")).toBeTruthy();
      const aiRow = screen.getByText("AI review").parentElement!;
      expect(within(aiRow).getByText("Nothing flagged")).toBeTruthy();
      const markedRow = screen.getByText("You marked").parentElement!;
      expect(within(markedRow).queryByText("Nothing flagged")).toBeNull();
   });

   it("filters only exact weak-dimension labels from the learner's own limit-10 response and preserves server order", async () => {
      const repository = fixturePreparationRepository();
      const progress = cloneProgress();
      progress.skill_labels = [skillRow("architecture", "weak")];
      repository.readProgress = async () => progress;
      const next = cloneNext();
      next.items = [
         item(1, "Synthetic architecture first", [{ code: "weak_dimension_evidence", label: "architecture" }]),
         item(2, "Synthetic framing", [{ code: "weak_dimension_evidence", label: "problem_framing" }]),
         item(3, "Synthetic architecture second", [{ code: "weak_dimension_evidence", label: "architecture" }]),
      ];
      const limits: (number | undefined)[] = [];
      repository.readNextProblems = async (options) => {
         limits.push(options?.limit);
         return next;
      };
      render(<S7Topics repository={repository} />);
      fireEvent.click(await screen.findByRole("button", { name: /Architecture: Needs work/ }));
      expect((await screen.findAllByText("Practise it")).length).toBeGreaterThan(0);
      expect(screen.getByText("Synthetic architecture first")).toBeTruthy();
      expect(screen.getByText("Synthetic architecture second")).toBeTruthy();
      expect(screen.queryByText("Synthetic framing")).toBeNull();
      expect(limits).toContain(10);
   });

   it("says no Problem is suggested when the learner's own response has no exact weak-skill match", async () => {
      const repository = fixturePreparationRepository();
      const progress = cloneProgress();
      progress.skill_labels = [skillRow("architecture", "weak")];
      repository.readProgress = async () => progress;
      const next = cloneNext();
      next.items = [item(1, "Synthetic framing", [{ code: "weak_dimension_evidence", label: "problem_framing" }])];
      repository.readNextProblems = async () => next;
      render(<S7Topics repository={repository} />);
      fireEvent.click(await screen.findByRole("button", { name: /Architecture: Needs work/ }));
      expect(await screen.findByText("No Problem to suggest yet")).toBeTruthy();
      expect(screen.getByRole("link", { name: "Browse practice" }).getAttribute("href")).toBe("/problems");
   });

   it("keeps owner topic notes separate: no skill rows, no Problem suggestions and no invented mistake count", async () => {
      render(<S7Topics repository={fixturePreparationRepository()} />);
      fireEvent.click(await screen.findByRole("button", { name: /caching/ }));
      expect(await screen.findByText("Your own note")).toBeTruthy();
      expect(screen.getByText("caching")).toBeTruthy();
      expect(screen.getByText("Mistakes for this note are in your mistake notebook.")).toBeTruthy();
      expect(screen.queryByText("AI review")).toBeNull();
      expect(screen.queryByText("Practise it")).toBeNull();
      expect(screen.queryByText(/You noted \d+ mistake/)).toBeNull();
      expect(screen.getByRole("link", { name: "See your mistakes" }).getAttribute("href")).toBe("/progress/mistakes");
   });

   it("keeps the two overview reads independent: recommendations can fail while the topic evidence renders", async () => {
      const repository = fixturePreparationRepository();
      repository.readNextProblems = () => Promise.reject(new Error("synthetic failure"));
      render(<S7Topics repository={repository} />);
      expect(await screen.findByText("Architecture")).toBeTruthy();
      expect(screen.getByText(/Your next Problem could not be read right now/)).toBeTruthy();
   });

   it("keeps the two overview reads independent: recommendations still render when topic evidence fails", async () => {
      const repository = fixturePreparationRepository();
      repository.readProgress = () => Promise.reject(new Error("synthetic failure"));
      render(<S7Topics repository={repository} />);
      expect(await screen.findByText(FIXTURE_NEXT_PROBLEMS.items[0].title)).toBeTruthy();
      expect(screen.getByText(/Your topics could not be read|could not be read/i)).toBeTruthy();
   });

   it("shows no Premium tag on a free candidate and the small tag on a premium candidate", async () => {
      const repository = fixturePreparationRepository();
      const next = cloneNext();
      next.items = [item(1, "Synthetic free", [], "free"), item(2, "Synthetic premium", [], "premium")];
      repository.readNextProblems = async () => next;
      render(<S7NextUp repository={repository} />);
      expect(await screen.findByText("Synthetic free")).toBeTruthy();
      expect(screen.getByText("Premium")).toBeTruthy();
      expect(screen.getAllByText("Premium")).toHaveLength(1);
   });
});

describe("the S7 start/resume sequence", () => {
   function rig(fetch?: typeof globalThis.fetch) {
      const api = createFakePracticeApi();
      installFakeAttempts(api, { consent: { requiredVersion: PRACTICE_TERMS_VERSION, accepted: true } });
      const token = api.signIn("ada");
      const client = createPracticeClient({ baseUrl: API, getAccessToken: async () => token, fetch: fetch ?? api.fetch });
      const controller = new AbortController();
      return { api, token, session: { client, signal: controller.signal, owner: "ada" } };
   }

   async function seedActive(api: ReturnType<typeof createFakePracticeApi>, token: string) {
      await api.fetch(`${API}/me/practice/attempts`, {
         method: "POST",
         headers: { Authorization: `Bearer ${token}`, "Idempotency-Key": "s7-start-seed-aaa" },
         body: JSON.stringify({ content_id: CONTENT, mode: "self", target_seniority: "senior" }),
      });
   }

   it("checks capability first, then the exact active-attempt read, and opens the explicit start flow when none exists", async () => {
      const { api, session } = rig();
      render(<StartPracticeControl contentId={CONTENT} title="Synthetic fixture problem: rate limiter" session={session} />);
      expect(api.requests).toHaveLength(0);
      fireEvent.click(screen.getByRole("button", { name: "Start practice: Synthetic fixture problem: rate limiter" }));
      expect(await screen.findByRole("dialog")).toBeTruthy();
      const routes = api.requests.map((request) => request.route);
      expect(routes.indexOf("capability")).toBeGreaterThanOrEqual(0);
      expect(routes.indexOf("list_attempts")).toBeGreaterThan(routes.indexOf("capability"));
      const activeRead = api.requests.find((request) => request.route === "list_attempts")!;
      expect(activeRead.query.content_id).toBe(CONTENT);
      expect(activeRead.query.status).toBe("active");
      expect(activeRead.query.limit).toBe("1");
      expect(routes).not.toContain("create_attempt");
   });

   it("rechecks capability and exact active attempts when the start flow is reopened after closing it", async () => {
      const { api, session } = rig();
      render(<StartPracticeControl contentId={CONTENT} title="Synthetic fixture problem: rate limiter" session={session} />);
      fireEvent.click(screen.getByRole("button", { name: "Start practice: Synthetic fixture problem: rate limiter" }));
      expect(await screen.findByRole("dialog")).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: "Not now" }));
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      fireEvent.click(screen.getByRole("button", { name: "Start practice: Synthetic fixture problem: rate limiter" }));
      expect(await screen.findByRole("dialog")).toBeTruthy();
      const routes = api.requests.map((request) => request.route);
      expect(routes.filter((route) => route === "capability")).toHaveLength(2);
      expect(routes.filter((route) => route === "list_attempts")).toHaveLength(2);
      expect(routes).not.toContain("create_attempt");
   });

   it("returns focus to the Start control when the start flow is closed", async () => {
      const { session } = rig();
      render(<StartPracticeControl contentId={CONTENT} title="Synthetic fixture problem: rate limiter" session={session} />);
      const trigger = screen.getByRole("button", { name: "Start practice: Synthetic fixture problem: rate limiter" });
      trigger.focus();
      fireEvent.click(trigger);
      expect(await screen.findByRole("dialog")).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: "Not now" }));
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      const closedTrigger = screen.getByRole("button", { name: "Start practice: Synthetic fixture problem: rate limiter" });
      await waitFor(() => expect(document.activeElement).toBe(closedTrigger));
   });

   it("resumes an active attempt without creating anything beside it", async () => {
      const { api, token, session } = rig();
      await seedActive(api, token);
      api.requests.length = 0;
      render(<StartPracticeControl contentId={CONTENT} title="Synthetic fixture problem: rate limiter" session={session} />);
      fireEvent.click(screen.getByRole("button", { name: "Start practice: Synthetic fixture problem: rate limiter" }));
      await waitFor(() => expect(push).toHaveBeenCalledWith(expect.stringMatching(/^\/practice\/attempts\//)));
      expect(api.requests.map((request) => request.route)).not.toContain("create_attempt");
   });

   it("still reads exact active attempts after a not-ready capability answer and resumes one rather than creating", async () => {
      const { api, token, session } = rig();
      api.script("capability", () => ({ status: 200, body: { practice_available: true, practice_ready: false, seniorities: [], ai_available: false, voice_available: false, plan: "free", consent: { practice_data: "accepted", practice_ai: "accepted" }, limits: null } }));
      await seedActive(api, token);
      api.requests.length = 0;
      render(<StartPracticeControl contentId={CONTENT} title="Synthetic fixture problem: rate limiter" session={session} />);
      fireEvent.click(screen.getByRole("button", { name: "Start practice: Synthetic fixture problem: rate limiter" }));
      await waitFor(() => expect(push).toHaveBeenCalledWith(expect.stringMatching(/^\/practice\/attempts\//)));
      const routes = api.requests.map((request) => request.route);
      expect(routes.indexOf("list_attempts")).toBeGreaterThan(routes.indexOf("capability"));
      expect(routes).not.toContain("create_attempt");
   });

   it("uses the existing not-ready practice state when no active attempt exists", async () => {
      const { api, session } = rig();
      api.script("capability", () => ({ status: 200, body: { practice_available: true, practice_ready: false, seniorities: [], ai_available: false, voice_available: false, plan: "free", consent: { practice_data: "accepted", practice_ai: "accepted" }, limits: null } }));
      api.requests.length = 0;
      render(<StartPracticeControl contentId={CONTENT} title="Synthetic fixture problem: rate limiter" session={session} />);
      fireEvent.click(screen.getByRole("button", { name: "Start practice: Synthetic fixture problem: rate limiter" }));
      expect(await screen.findByText("Practice opens when this Problem is released.")).toBeTruthy();
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(api.requests.map((request) => request.route)).not.toContain("create_attempt");
   });

   it("fails closed with retry copy when the active-attempt read fails after a good capability read", async () => {
      const api = createFakePracticeApi();
      const realFetch = api.fetch;
      let activeReads = 0;
      const failingFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
         const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
         if (url.includes("/me/practice/attempts") && url.includes("status=active") && activeReads === 0) {
            activeReads += 1;
            return new Response(JSON.stringify({ detail: "failure", code: "internal_error" }), { status: 500, headers: { "content-type": "application/json" } });
         }
         return realFetch(input, init);
      }) as typeof fetch;
      installFakeAttempts(api, { consent: { requiredVersion: PRACTICE_TERMS_VERSION, accepted: true } });
      const token = api.signIn("ada");
      const client = createPracticeClient({ baseUrl: API, getAccessToken: async () => token, fetch: failingFetch });
      const controller = new AbortController();
      render(<StartPracticeControl contentId={CONTENT} title="Synthetic fixture problem: rate limiter" session={{ client, signal: controller.signal, owner: "ada" }} />);
      fireEvent.click(screen.getByRole("button", { name: "Start practice: Synthetic fixture problem: rate limiter" }));
      expect(await screen.findByText("The practice state could not be checked. Try again.")).toBeTruthy();
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(api.requests.map((request) => request.route)).not.toContain("create_attempt");
      fireEvent.click(screen.getByRole("button", { name: "Try again: start practice for Synthetic fixture problem: rate limiter" }));
      expect(await screen.findByRole("dialog")).toBeTruthy();
      expect(api.requests.map((request) => request.route)).not.toContain("create_attempt");
   });

   it("fails closed without reading attempts or creating when the capability read itself fails", async () => {
      const { api, session } = rig();
      api.script("capability", () => ({ status: 500, body: { detail: "synthetic failure" } }));
      api.requests.length = 0;
      render(<StartPracticeControl contentId={CONTENT} title="Synthetic fixture problem: rate limiter" session={session} />);
      fireEvent.click(screen.getByRole("button", { name: "Start practice: Synthetic fixture problem: rate limiter" }));
      expect(await screen.findByText("The practice state could not be checked. Try again.")).toBeTruthy();
      const routes = api.requests.map((request) => request.route);
      expect(routes).toContain("capability");
      expect(routes).not.toContain("list_attempts");
      expect(routes).not.toContain("create_attempt");
   });

   it("shows the existing unavailable state without practice reads when the practice flag is off", async () => {
      vi.stubEnv("NEXT_PUBLIC_PRACTICE_ENABLED", "false");
      const { api, session } = rig();
      render(<StartPracticeControl contentId={CONTENT} title="Synthetic fixture problem: rate limiter" session={session} />);
      expect(await screen.findByText("Practice is not available right now.")).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: "Start practice: Synthetic fixture problem: rate limiter" }));
      expect(api.requests).toHaveLength(0);
   });

   it("uses the existing unavailable state for a missing or withdrawn capability rather than a retryable check failure", async () => {
      const { api, session } = rig();
      api.script("capability", () => ({ status: 404, body: { detail: "missing", code: "not_found" } }));
      api.requests.length = 0;
      render(<StartPracticeControl contentId={CONTENT} title="Synthetic fixture problem: rate limiter" session={session} />);
      fireEvent.click(screen.getByRole("button", { name: "Start practice: Synthetic fixture problem: rate limiter" }));
      expect(await screen.findByText("Practice is not available right now.")).toBeTruthy();
      const routes = api.requests.map((request) => request.route);
      expect(routes).toContain("capability");
      expect(routes).not.toContain("list_attempts");
      expect(routes).not.toContain("create_attempt");
      fireEvent.click(screen.getByRole("button", { name: "Start practice: Synthetic fixture problem: rate limiter" }));
      expect(api.requests.filter((request) => request.route === "capability")).toHaveLength(1);
   });
});
