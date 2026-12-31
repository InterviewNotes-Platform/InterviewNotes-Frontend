import type { ComponentProps } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createFakePracticeApi, failure } from "@/lib/practice-workspace/fakeApi";
import { FAKE_PROBLEMS, installFakeAttempts } from "@/lib/practice-workspace/fakeAttempts";
import { PRACTICE_DATA_NOTICE, PRACTICE_TERMS_HREF, PRACTICE_TERMS_VERSION } from "@/lib/practice-terms";

const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("next/link", async () => {
   const { createElement } = await import("react");
   return { default: ({ prefetch, ...props }: ComponentProps<"a"> & { prefetch?: boolean }) => createElement("a", { "data-prefetch": String(prefetch), ...props }) };
});

import { PracticeCard } from "./PracticeCard";

const API = "https://api.example.test";
const CONTENT = "problem.llm-attribute-extraction-pipeline";
const SENIORITIES = ["senior", "staff"];
// The version the server requires must be the one whose text this build shows (P9-T17).
const TERMS = PRACTICE_TERMS_VERSION;

function rig(options: { consent?: { requiredVersion: string | null; accepted?: boolean }; problemSeniorities?: typeof FAKE_PROBLEMS[string]["seniorities"] } = {}) {
   const api = createFakePracticeApi();
   // As in production, the seniorities the service offers for the Problem are the same ones the reader derived.
   const problems = options.problemSeniorities ? { ...FAKE_PROBLEMS, [CONTENT]: { ...FAKE_PROBLEMS[CONTENT], seniorities: options.problemSeniorities } } : undefined;
   const store = installFakeAttempts(api, { problems, consent: options.consent ?? { requiredVersion: TERMS, accepted: false } });
   const token = api.signIn("ada");
   const ui = (props: Partial<ComponentProps<typeof PracticeCard>> = {}) => (
      <PracticeCard contentId={CONTENT} apiUrl={API} seniorities={SENIORITIES} owner="ada" getAccessToken={async () => token} fetch={api.fetch} {...props} />
   );
   return { api, store, token, ui };
}

// The card makes two attempt reads — the active one for Resume, a general one for the review and feedback rows —
// so a scripted list must answer each with what its filter asks, as the server would.
function scriptAttempts(api: ReturnType<typeof createFakePracticeApi>, rows: Record<string, unknown>[]) {
   api.script("list_attempts", (request) => ({
      status: 200,
      body: { items: rows.filter((row) => (request.query.status ? row.status === request.query.status : true)), next_cursor: null },
   }));
}

const control = () => screen.queryByRole("button", { name: "Start practice" });
const card = () => screen.getByRole("region", { name: "Practice this Problem" });
async function settle() {
   await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
   });
}

// The start control is inert until the open-attempt read answers, so a click that means to start waits for it —
// otherwise an early click is correctly swallowed and the test hangs under load.
async function clickStart() {
   await waitFor(() => expect(within(card()).getByRole("button", { name: "Start practice" })).not.toHaveAttribute("aria-disabled", "true"));
   fireEvent.click(within(card()).getByRole("button", { name: "Start practice" }));
}

beforeEach(() => {
   vi.stubEnv("NEXT_PUBLIC_PRACTICE_ENABLED", "true");
   push.mockReset();
});
afterEach(() => vi.unstubAllEnvs());

describe("when the card appears", () => {
   it("appears when the backend says practice is ready for this Problem", async () => {
      const { ui } = rig();
      render(ui());
      expect(await screen.findByRole("button", { name: "Start practice" })).toBeInTheDocument();
   });

   it("names the availability check while it is pending instead of rendering nothing", async () => {
      const { ui, api } = rig();
      // A slow service, as a cold backend is: every answer takes a little while. The entry must say what it is doing (RC-2).
      const slow: typeof fetch = async (input, init) => {
         await new Promise((resolve) => setTimeout(resolve, 50));
         return api.fetch(input, init);
      };
      render(ui({ fetch: slow }));
      const checking = await screen.findByText("Checking whether you can practice this Problem…");
      expect(checking).toHaveAttribute("role", "status");
      expect(await screen.findByRole("button", { name: "Start practice" })).toBeInTheDocument();
      expect(screen.queryByText("Checking whether you can practice this Problem…")).not.toBeInTheDocument();
   });

   it("says practice is not available here yet, and asks nothing, with the frontend flag off", async () => {
      vi.stubEnv("NEXT_PUBLIC_PRACTICE_ENABLED", "false");
      const { ui, api } = rig();
      render(ui());
      await settle();
      expect(control()).not.toBeInTheDocument();
      expect(screen.getByText("Practice isn't available here yet. You can study the worked design now.")).toBeInTheDocument();
      expect(api.requests).toHaveLength(0);
   });

   it("offers a signed-out visitor a sign-in path without asking the backend", async () => {
      const { ui, api } = rig();
      render(ui({ owner: null, getAccessToken: async () => null }));
      await settle();
      expect(control()).not.toBeInTheDocument();
      expect(screen.getByRole("link", { name: "Sign in to practice" })).toHaveAttribute("href", `/login?redirect=${encodeURIComponent("/problems/llm-attribute-extraction-pipeline")}`);
      expect(api.requests).toHaveLength(0);
   });

   it("says when this Problem has not been released for practice", async () => {
      const { ui, api } = rig();
      api.script("capability", { status: 200, body: { practice_available: true, practice_ready: false, ai_available: false, voice_available: false, plan: "free", consent: { practice_data: "required", practice_ai: "required" }, limits: null } });
      render(ui());
      expect(await screen.findByText("Practice opens when this Problem is released.")).toBeInTheDocument();
      expect(control()).not.toBeInTheDocument();
   });

   it("says when the practice service is unavailable to the caller", async () => {
      const { ui, api } = rig();
      api.setEnabled(false);
      render(ui());
      expect(await screen.findByText("Practice isn't available here yet. You can study the worked design now.")).toBeInTheDocument();
      expect(control()).not.toBeInTheDocument();
   });

   it("says when the availability check failed and retries it on request", async () => {
      const { ui, api } = rig();
      api.failNext("network");
      render(ui());
      expect(await screen.findByText("We couldn't check practice right now.")).toBeInTheDocument();
      expect(api.requests.map((request) => request.route)).toEqual(["capability"]);
      fireEvent.click(screen.getByRole("button", { name: "Retry" }));
      expect(await screen.findByRole("button", { name: "Start practice" })).toBeInTheDocument();
      // The reads settle after the button appears — assert the recovery's full shape once they have.
      await waitFor(() => expect(api.requests.map((request) => request.route)).toEqual(["capability", "capability", "list_attempts", "list_attempts", "get_preference"]));
   });

   it.each([
      ["the backend's practice flag is off", (api: ReturnType<typeof rig>["api"]) => api.setEnabled(false)],
      ["the caller is outside the rollout", (api: ReturnType<typeof rig>["api"]) => api.setAdmitted(false)],
      ["the Problem is not ready", (api: ReturnType<typeof rig>["api"]) => api.script("capability", { status: 200, body: { practice_available: true, practice_ready: false, ai_available: false, voice_available: false, plan: "free", consent: { practice_data: "required", practice_ai: "required" }, limits: null } })],
      ["practice is not available", (api: ReturnType<typeof rig>["api"]) => api.script("capability", { status: 200, body: { practice_available: false, practice_ready: true, ai_available: false, voice_available: false, plan: "free", consent: { practice_data: "required", practice_ai: "required" }, limits: null } })],
      ["the answer is malformed", (api: ReturnType<typeof rig>["api"]) => api.script("capability", { status: 200, body: { practice_available: "yes" } })],
      ["the network fails", (api: ReturnType<typeof rig>["api"]) => api.failNext("network")],
   ])("does not appear when %s, whatever the frontend flag says", async (_name, break_) => {
      const { ui, api } = rig();
      break_(api);
      render(ui());
      await settle();
      expect(control()).not.toBeInTheDocument();
   });

   it("does not offer practice when the Problem names no targeted seniority, and says it is not released for practice", async () => {
      const { ui, api } = rig();
      render(ui({ seniorities: [] }));
      await settle();
      expect(control()).not.toBeInTheDocument();
      expect(screen.getByText("Practice opens when this Problem is released.")).toBeInTheDocument();
      expect(api.requests).toHaveLength(0);
   });

   it("is not inferred from the Problem's category, tags or entitlement: only the capability answer shows it", async () => {
      const { ui, api } = rig({});
      api.script("capability", (request) => {
         void request;
         return { status: 200, body: { practice_available: true, practice_ready: false, ai_available: false, voice_available: false, plan: "premium", consent: { practice_data: "accepted", practice_ai: "required" }, limits: null } };
      });
      render(ui());
      await settle();
      expect(control()).not.toBeInTheDocument();
   });

   it("asks the capability for this Problem only, and fetches no reference material", async () => {
      const { ui, api } = rig();
      render(ui());
      await screen.findByRole("button", { name: "Start practice" });
      await waitFor(() => expect(api.requests.map((request) => request.route)).toEqual(["capability", "list_attempts", "list_attempts", "get_preference"]));
      expect(api.requests[0].query).toEqual({ content_id: CONTENT });
      expect(api.requests.some((request) => request.route === "get_reference")).toBe(false);
   });

   it("offers to resume an active attempt on the Problem, without prefetching it", async () => {
      const { ui, api, token, store } = rig({ consent: { requiredVersion: TERMS, accepted: true } });
      const { createPracticeClient } = await import("@/lib/practice-workspace/client");
      const client = createPracticeClient({ baseUrl: API, getAccessToken: async () => token, fetch: api.fetch });
      const created = await client.createAttempt({ content_id: CONTENT, mode: "self", target_seniority: "senior" }, "resume-key-aaaaaaaaaa");
      render(ui());
      const link = await screen.findByRole("link", { name: "Resume at stage 1" });
      expect(link).toHaveAttribute("href", `/practice/attempts/${created.status === "ok" ? created.data.id : ""}`);
      expect(link).toHaveAttribute("data-prefetch", "false");
      // With an open attempt Resume is the one clear next step: the second start is the outline button,
      // never a filled one beside it (design review nit, #243).
      expect(await screen.findByRole("button", { name: "Start another attempt" })).toHaveAttribute("data-variant", "outline");
      void store;
   });

   it("keeps the first start the filled button while no attempt is open", async () => {
      const { ui } = rig({ consent: { requiredVersion: TERMS, accepted: true } });
      render(ui());
      expect(await screen.findByRole("button", { name: "Start practice" })).toHaveAttribute("data-variant", "default");
   });

   it("steps the start options back while the newest attempt is being reviewed, linking to it (§6)", async () => {
      const { ui, api } = rig();
      const row = { id: "att-review-1", content_id: CONTENT, mode: "self", target_seniority: "senior", status: "evaluating", stages_done: 6, stages_total: 6, updated_at: "2026-12-20T10:00:00.000Z", submitted_at: "2026-12-20T10:00:00.000Z" };
      scriptAttempts(api, [row]);
      render(ui());
      const link = await screen.findByRole("link", { name: "See your attempt" });
      expect(link).toHaveAttribute("href", "/practice/attempts/att-review-1");
      expect(screen.getByText("Your attempt is being reviewed.")).toBeInTheDocument();
      expect(control()).not.toBeInTheDocument();
   });

   it("keeps the way back to an older active attempt while the newest is being reviewed", async () => {
      const { ui, api } = rig();
      // Start a self-guided attempt, leave it active; start and submit an AI one later. The review is
      // the news, but resuming is not a start option — the active attempt keeps its link.
      const newerReviewing = { id: "att-review-1", content_id: CONTENT, mode: "ai", target_seniority: "senior", status: "evaluating", stages_done: 6, stages_total: 6, updated_at: "2026-12-21T10:00:00.000Z", submitted_at: "2026-12-21T10:00:00.000Z" };
      const olderActive = { id: "att-active-0", content_id: CONTENT, mode: "self", target_seniority: "senior", status: "active", stages_done: 2, stages_total: 6, updated_at: "2026-12-20T10:00:00.000Z", submitted_at: null };
      scriptAttempts(api, [newerReviewing, olderActive]);
      render(ui());
      expect(await screen.findByText("Your attempt is being reviewed.")).toBeInTheDocument();
      expect(screen.getByRole("link", { name: "See your attempt" })).toHaveAttribute("href", "/practice/attempts/att-review-1");
      // The active read answers separately from the newest-first list, so the link is awaited, not expected.
      expect(await screen.findByRole("link", { name: "Resume at stage 3" })).toHaveAttribute("href", "/practice/attempts/att-active-0");
      expect(control()).not.toBeInTheDocument();
   });

   it("keeps the start options for a self-guided submitted attempt, offering to see it — submitted is final without AI", async () => {
      const { ui, api } = rig();
      const row = { id: "att-sub-1", content_id: CONTENT, mode: "self", target_seniority: "senior", status: "submitted", stages_done: 6, stages_total: 6, updated_at: "2026-12-20T10:00:00.000Z", submitted_at: "2026-12-20T10:00:00.000Z" };
      scriptAttempts(api, [row]);
      render(ui());
      const link = await screen.findByRole("link", { name: "See your attempt" });
      expect(link).toHaveAttribute("href", "/practice/attempts/att-sub-1");
      expect(await screen.findByRole("button", { name: "Start practice" })).toBeInTheDocument();
      expect(screen.queryByText("Your attempt is being reviewed.")).not.toBeInTheDocument();
   });

   it("shows no review row when an older evaluating attempt has a newer active one — the newest decides", async () => {
      const { ui, api } = rig();
      // The server's list is newest-first by creation: the active row is the newer one.
      const newerActive = { id: "att-active-1", content_id: CONTENT, mode: "self", target_seniority: "senior", status: "active", stages_done: 2, stages_total: 6, updated_at: "2026-12-21T10:00:00.000Z", submitted_at: null };
      const olderReviewing = { id: "att-review-0", content_id: CONTENT, mode: "ai", target_seniority: "senior", status: "evaluating", stages_done: 6, stages_total: 6, updated_at: "2026-12-20T10:00:00.000Z", submitted_at: "2026-12-20T10:00:00.000Z" };
      scriptAttempts(api, [newerActive, olderReviewing]);
      render(ui());
      expect(await screen.findByRole("link", { name: "Resume at stage 3" })).toHaveAttribute("href", "/practice/attempts/att-active-1");
      expect(screen.queryByText("Your attempt is being reviewed.")).not.toBeInTheDocument();
      // With an open attempt the second start control says what it is: another attempt beside the open one.
      expect(await screen.findByRole("button", { name: "Start another attempt" })).toBeInTheDocument();
   });

   it("keeps the start options when the newest attempt's evaluation failed, offering to see it", async () => {
      const { ui, api } = rig();
      const row = { id: "att-failed-1", content_id: CONTENT, mode: "ai", target_seniority: "senior", status: "evaluation_failed", stages_done: 6, stages_total: 6, updated_at: "2026-12-20T10:00:00.000Z", submitted_at: "2026-12-20T10:00:00.000Z" };
      scriptAttempts(api, [row]);
      render(ui());
      const link = await screen.findByRole("link", { name: "See your attempt" });
      expect(link).toHaveAttribute("href", "/practice/attempts/att-failed-1");
      expect(await screen.findByRole("button", { name: "Start practice" })).toBeInTheDocument();
      expect(screen.queryByText("Your attempt is being reviewed.")).not.toBeInTheDocument();
   });

   it("offers feedback on an evaluated attempt alongside the start options (§6)", async () => {
      const { ui, api } = rig();
      const row = { id: "att-eval-1", content_id: CONTENT, mode: "self", target_seniority: "senior", status: "evaluated", stages_done: 6, stages_total: 6, updated_at: "2026-12-20T10:00:00.000Z", submitted_at: "2026-12-20T09:00:00.000Z" };
      scriptAttempts(api, [row]);
      render(ui());
      const link = await screen.findByRole("link", { name: "See feedback" });
      expect(link).toHaveAttribute("href", "/practice/attempts/att-eval-1");
      expect(await screen.findByRole("button", { name: "Start practice" })).toBeInTheDocument();
   });

   it("keeps Start inactive until the open-attempt read answers, and offers Retry rather than Start on its failure", async () => {
      const { ui, api } = rig();
      // An active read that never answers inside the test: while it is in the air the start control must not take
      // Resume's place, and the click is inert — timing cannot flake what never arrives.
      const realFetch = api.fetch.bind(api);
      const openActive: typeof fetch = (input, init) => {
         if (String(input).includes("status=active")) return new Promise<Response>(() => {});
         return realFetch(input as never, init);
      };
      render(ui({ fetch: openActive }));
      expect(await screen.findByText("Checking your open attempts…")).toBeInTheDocument();
      const start = screen.getByRole("button", { name: "Start practice" });
      expect(start).toHaveAttribute("aria-disabled", "true");
      fireEvent.click(start);
      // Nothing was checked or started: the click is inert while the read is out.
      expect(api.requests.filter((request) => request.route === "get_consent")).toHaveLength(0);
      expect(screen.getByRole("button", { name: "Start practice" })).toHaveAttribute("aria-disabled", "true");
   });

   it("enables Start once the open-attempt read answers", async () => {
      const { ui } = rig();
      render(ui());
      const start = await screen.findByRole("button", { name: "Start practice" });
      fireEvent.click(within(card()).getByRole("radio", { name: "Senior" }));
      await settle();
      // A level is chosen and the read has answered, so nothing holds the control back.
      expect(start).not.toHaveAttribute("aria-disabled", "true");
   });

   it("offers Retry and never Start when the open-attempt read fails", async () => {
      const { ui, api } = rig();
      const realFetch = api.fetch.bind(api);
      const failActive: typeof fetch = async (input, init) => {
         if (String(input).includes("status=active")) return Promise.reject(new TypeError("network"));
         return realFetch(input as never, init);
      };
      render(ui({ fetch: failActive }));
      expect(await screen.findByText("We could not check your open attempts.")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
      const start = screen.getByRole("button", { name: "Start practice" });
      expect(start).toHaveAttribute("aria-disabled", "true");
      fireEvent.click(start);
      expect(api.requests.filter((request) => request.route === "get_consent")).toHaveLength(0);
   });

   it("says the failed open-attempt read while the newest attempt is being reviewed, with the same Retry", async () => {
      const { ui, api } = rig();
      const realFetch = api.fetch.bind(api);
      const failActive: typeof fetch = async (input, init) => {
         if (String(input).includes("status=active")) return Promise.reject(new TypeError("network"));
         return realFetch(input as never, init);
      };
      const row = { id: "att-review-1", content_id: CONTENT, mode: "self", target_seniority: "senior", status: "evaluating", stages_done: 6, stages_total: 6, updated_at: "2026-12-20T10:00:00.000Z", submitted_at: "2026-12-20T10:00:00.000Z" };
      scriptAttempts(api, [row]);
      render(ui({ fetch: failActive }));
      expect(await screen.findByText("Your attempt is being reviewed.")).toBeInTheDocument();
      expect(await screen.findByText("We could not check your open attempts.")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
   });
});

describe("choosing a seniority", () => {
   it("offers only the seniorities the Problem targets and starts nothing until one is chosen", async () => {
      const { ui, store } = rig();
      render(ui());
      await screen.findByRole("button", { name: "Start practice" });
      const radios = within(card()).getAllByRole("radio");
      expect(radios.map((radio) => (radio as HTMLInputElement).value)).toEqual(["senior", "staff"]);
      expect(within(card()).queryByRole("radio", { name: /Mid|Principal/ })).not.toBeInTheDocument();
      fireEvent.click(within(card()).getByRole("button", { name: "Start practice" }));
      await settle();
      expect(store.calls("get_consent")).toHaveLength(0);
      expect(store.calls("create_attempt")).toHaveLength(0);
   });

   it("offers the server's own list when the capability gives one (A-01), over the reader-derived one", async () => {
      const { ui, api } = rig();
      api.script("capability", { status: 200, body: { practice_available: true, practice_ready: true, ai_available: false, voice_available: false, plan: "free", consent: { practice_data: "required", practice_ai: "required" }, limits: null, seniorities: ["junior", "staff", "principal"] } });
      render(ui());
      await screen.findByRole("button", { name: "Start practice" });
      expect(within(card()).getAllByRole("radio").map((radio) => (radio as HTMLInputElement).value)).toEqual(["junior", "staff", "principal"]);
   });

   it("preselects the learner's saved default seniority when this Problem targets it (P9-AC-01.8)", async () => {
      const { ui, api } = rig();
      api.script("get_preference", { status: 200, body: { default_seniority: "staff", version: 3 } });
      render(ui());
      await screen.findByRole("button", { name: "Start practice" });
      await within(card()).findByRole("radio", { name: "Staff" });
      await waitFor(() => expect(within(card()).getByRole("radio", { name: "Staff" })).toBeChecked());
   });

   it("preselects nothing when the saved default is not a seniority this Problem targets (no mapping is assumed)", async () => {
      const { ui, api } = rig();
      api.script("get_preference", { status: 200, body: { default_seniority: "principal", version: 1 } });
      render(ui());
      await screen.findByRole("button", { name: "Start practice" });
      await settle();
      expect(within(card()).getAllByRole("radio").every((radio) => !(radio as HTMLInputElement).checked)).toBe(true);
   });

   it("records the started seniority as the default from the version it read, once, and never without a read", async () => {
      const { ui, api, store } = rig({ consent: { requiredVersion: TERMS, accepted: true } });
      api.script("get_preference", { status: 200, body: { default_seniority: null, version: 0 } });
      api.script("put_preference", { status: 200, body: { default_seniority: "senior", version: 1 } });
      render(ui());
      await screen.findByRole("button", { name: "Start practice" });
      await settle();
      fireEvent.click(within(card()).getByRole("radio", { name: "Senior" }));
      await clickStart();
      await settle();
      await settle();
      expect(store.calls("create_attempt")).toHaveLength(1);
      const writes = api.requests.filter((request) => request.route === "put_preference");
      expect(writes).toHaveLength(1);
      expect(writes[0].body).toEqual({ default_seniority: "senior", version: null });
   });

   it("writes no default when the preference could not be read", async () => {
      const { ui, api, store } = rig({ consent: { requiredVersion: TERMS, accepted: true } });
      api.script("get_preference", { status: 503, body: { code: "unavailable" } });
      render(ui());
      await screen.findByRole("button", { name: "Start practice" });
      await settle();
      fireEvent.click(within(card()).getByRole("radio", { name: "Senior" }));
      await clickStart();
      await settle();
      await settle();
      expect(store.calls("create_attempt")).toHaveLength(1);
      expect(api.requests.filter((request) => request.route === "put_preference")).toHaveLength(0);
   });

   it("preselects the only targeted seniority", async () => {
      const { ui } = rig({ problemSeniorities: ["staff"] });
      render(ui({ seniorities: ["staff"] }));
      await screen.findByRole("button", { name: "Start practice" });
      expect(within(card()).getByRole("radio", { name: "Staff" })).toBeChecked();
   });
});

describe("the practice-data acknowledgement", () => {
   async function toNotice(r: ReturnType<typeof rig>, seniority = "Senior") {
      render(r.ui());
      await screen.findByRole("button", { name: "Start practice" });
      fireEvent.click(within(card()).getByRole("radio", { name: seniority }));
      await clickStart();
      await within(card()).findByRole("heading", { name: "Before you practice" });
   }

   it("is shown before anything is created and records nothing until the learner accepts", async () => {
      const r = rig();
      await toNotice(r);
      const items = within(card()).getAllByRole("listitem").map((item) => item.textContent);
      expect(items).toEqual([...PRACTICE_DATA_NOTICE.points]);
      expect(card()).toHaveTextContent("You don't need to accept this to read Problems.");
      expect(within(card()).getByRole("link", { name: `Read the practice data terms (version ${TERMS}), opens in a new tab` })).toHaveAttribute("href", PRACTICE_TERMS_HREF);
      expect(card()).not.toHaveTextContent(/Draft notice/);
      expect(r.store.calls("post_consent")).toHaveLength(0);
      expect(r.store.calls("create_attempt")).toHaveLength(0);
   });

   it("states the retention rule and backup behaviour without an unverified period, region or provider claim, and has no AI or voice consent", async () => {
      const r = rig();
      await toNotice(r);
      const text = card().textContent ?? "";
      expect(text).toContain("We keep it until you delete it or your account is removed. Nothing deletes it on a timer.");
      expect(text).toContain("We keep no automatic backups, so export anything you want to keep.");
      expect(text).toContain("Withdrawing stops new attempts and deletes nothing.");
      expect(text).not.toMatch(/region|retention period|days|hours|voice|microphone|Groq|OpenAI|immediately removed from (all )?backups|zero (data )?retention/i);
      expect(r.store.calls("get_consent")).toHaveLength(1);
      expect(r.api.requests.some((request) => (request.body as { document_id?: string } | undefined)?.document_id === "practice-ai")).toBe(false);
   });

   it("accepts the applicable version, creates one self-guided attempt and opens the workspace", async () => {
      const r = rig();
      render(r.ui());
      await screen.findByRole("button", { name: "Start practice" });
      fireEvent.click(within(card()).getByRole("radio", { name: "Senior" }));
      await clickStart();
      await within(card()).findByRole("heading", { name: "Before you practice" });
      fireEvent.click(within(card()).getByRole("button", { name: "Accept and start" }));
      await vi.waitFor(() => expect(push).toHaveBeenCalledTimes(1));
      expect(r.store.calls("post_consent")[0].body).toEqual({ document_id: "practice-data", document_version: TERMS });
      const create = r.store.calls("create_attempt");
      expect(create).toHaveLength(1);
      expect(create[0].body).toEqual({ content_id: CONTENT, mode: "self", target_seniority: "senior" });
      expect(create[0].headers["Idempotency-Key"]).toMatch(/^[A-Za-z0-9_-]{16,64}$/);
      expect(push).toHaveBeenCalledWith(expect.stringMatching(/^\/practice\/attempts\/00000000-0000-4000-8000-/));
   });

   it("declining leaves the reader usable: nothing recorded, nothing created, focus back on the entry", async () => {
      const r = rig();
      await toNotice(r);
      fireEvent.click(within(card()).getByRole("button", { name: "Decline" }));
      expect(within(card()).queryByRole("heading", { name: "Before you practice" })).not.toBeInTheDocument();
      expect(r.store.calls("post_consent")).toHaveLength(0);
      expect(r.store.calls("create_attempt")).toHaveLength(0);
      expect(push).not.toHaveBeenCalled();
      expect(screen.getByRole("button", { name: "Start practice" })).toBeInTheDocument();
   });

   it("fails closed when no notice version is required: nothing is accepted and nothing is created", async () => {
      const r = rig({ consent: { requiredVersion: null } });
      render(r.ui());
      await screen.findByRole("button", { name: "Start practice" });
      fireEvent.click(within(card()).getByRole("radio", { name: "Senior" }));
      await clickStart();
      await within(card()).findByText("Practice is not available right now.");
      expect(r.store.calls("post_consent")).toHaveLength(0);
      expect(r.store.calls("create_attempt")).toHaveLength(0);
      expect(within(card()).queryByRole("heading", { name: "Before you practice" })).not.toBeInTheDocument();
   });

   it("does not start when the notice status cannot be read", async () => {
      const r = rig();
      r.api.script("get_consent", { status: 200, body: { practice_data: "oops" } });
      render(r.ui());
      await screen.findByRole("button", { name: "Start practice" });
      fireEvent.click(within(card()).getByRole("radio", { name: "Senior" }));
      await clickStart();
      await within(card()).findByText(/could not check the practice notice, so nothing was started/);
      expect(r.store.calls("create_attempt")).toHaveLength(0);
   });

   it("fails closed when the server changes to a version whose text this build does not show", async () => {
      const r = rig();
      await toNotice(r);
      r.store.setConsent({ requiredVersion: "2099-01-01" });
      fireEvent.click(within(card()).getByRole("button", { name: "Accept and start" }));
      await within(card()).findByText("Practice is not available right now.");
      expect(r.store.calls("post_consent").map((call) => call.body)).toEqual([{ document_id: "practice-data", document_version: TERMS }]);
      expect(r.store.calls("create_attempt")).toHaveLength(0);
   });

   it("fails closed when the server requires a version other than this build's terms: nothing is accepted and nothing is created", async () => {
      const r = rig({ consent: { requiredVersion: "draft-1" } });
      render(r.ui());
      await screen.findByRole("button", { name: "Start practice" });
      fireEvent.click(within(card()).getByRole("radio", { name: "Senior" }));
      await clickStart();
      await within(card()).findByText("Practice is not available right now.");
      expect(r.store.calls("post_consent")).toHaveLength(0);
      expect(r.store.calls("create_attempt")).toHaveLength(0);
   });

   it("asks again, with the changed-terms note, when the learner's accepted version is outdated", async () => {
      const r = rig({ consent: { requiredVersion: TERMS } });
      r.api.script("get_consent", {
         status: 200,
         body: {
            practice_data: { state: "outdated", required_version: TERMS, accepted_version: "2026-01-01", accepted_at: "2026-01-01T00:00:00Z", withdrawn_at: null },
            practice_ai: { state: "required", required_version: null, accepted_version: null, accepted_at: null, withdrawn_at: null },
         },
      });
      await toNotice(r);
      expect(within(card()).getByRole("alert")).toHaveTextContent(PRACTICE_DATA_NOTICE.changedNote);
      expect(r.store.calls("create_attempt")).toHaveLength(0);
   });

   it("skips the notice when the applicable version was already accepted", async () => {
      const r = rig({ consent: { requiredVersion: TERMS, accepted: true } });
      render(r.ui());
      await screen.findByRole("button", { name: "Start practice" });
      fireEvent.click(within(card()).getByRole("radio", { name: "Staff" }));
      await clickStart();
      await vi.waitFor(() => expect(push).toHaveBeenCalledTimes(1));
      expect(r.store.calls("post_consent")).toHaveLength(0);
      expect((r.store.calls("create_attempt")[0].body as { target_seniority: string }).target_seniority).toBe("staff");
   });
});

describe("choosing the format", () => {
   it("offers guided and interview, guided pressed by default, and no interview length until interview is chosen", async () => {
      const { ui } = rig();
      render(ui());
      await screen.findByRole("button", { name: "Start practice" });
      expect(within(card()).getByRole("button", { name: /Guided/ })).toHaveAttribute("aria-pressed", "true");
      expect(within(card()).getByRole("button", { name: /Interview/ })).toHaveAttribute("aria-pressed", "false");
      expect(within(card()).queryByRole("group", { name: "Choose the interview length in minutes" })).not.toBeInTheDocument();
   });

   it("offers the interview length only with the interview format, 60 minutes by default", async () => {
      const { ui } = rig();
      render(ui());
      await screen.findByRole("button", { name: "Start practice" });
      fireEvent.click(within(card()).getByRole("button", { name: /Interview/ }));
      const lengths = within(card()).getByRole("group", { name: "Choose the interview length in minutes" });
      expect(within(lengths).getByRole("button", { name: "60 min" })).toHaveAttribute("aria-pressed", "true");
      fireEvent.click(within(card()).getByRole("button", { name: /Guided/ }));
      expect(within(card()).queryByRole("group", { name: "Choose the interview length in minutes" })).not.toBeInTheDocument();
   });

   it("sends the interview format and chosen minutes on create, and nothing of either in guided", async () => {
      const r = rig();
      render(r.ui());
      await screen.findByRole("button", { name: "Start practice" });
      fireEvent.click(within(card()).getByRole("radio", { name: "Senior" }));
      fireEvent.click(within(card()).getByRole("button", { name: /Interview/ }));
      fireEvent.click(within(card()).getByRole("button", { name: "45 min" }));
      await clickStart();
      await within(card()).findByRole("heading", { name: "Before you practice" });
      fireEvent.click(within(card()).getByRole("button", { name: "Accept and start" }));
      await vi.waitFor(() => expect(push).toHaveBeenCalledTimes(1));
      const create = r.store.calls("create_attempt");
      expect(create).toHaveLength(1);
      expect(create[0].body).toEqual({ content_id: CONTENT, mode: "self", target_seniority: "senior", practice_format: "interview", time_limit_minutes: 45 });
   });

   it("sends no format members at all when guided is left chosen (guided is semantic absence)", async () => {
      const r = rig();
      render(r.ui());
      await screen.findByRole("button", { name: "Start practice" });
      fireEvent.click(within(card()).getByRole("radio", { name: "Senior" }));
      await clickStart();
      await within(card()).findByRole("heading", { name: "Before you practice" });
      fireEvent.click(within(card()).getByRole("button", { name: "Accept and start" }));
      await vi.waitFor(() => expect(push).toHaveBeenCalledTimes(1));
      expect(r.store.calls("create_attempt")[0].body).toEqual({ content_id: CONTENT, mode: "self", target_seniority: "senior" });
   });

   it("keeps the chosen length when the format is toggled back to interview", async () => {
      const r = rig();
      render(r.ui());
      await screen.findByRole("button", { name: "Start practice" });
      fireEvent.click(within(card()).getByRole("radio", { name: "Senior" }));
      fireEvent.click(within(card()).getByRole("button", { name: /Interview/ }));
      fireEvent.click(within(card()).getByRole("button", { name: "30 min" }));
      fireEvent.click(within(card()).getByRole("button", { name: /Guided/ }));
      fireEvent.click(within(card()).getByRole("button", { name: /Interview/ }));
      expect(within(card()).getByRole("button", { name: "30 min" })).toHaveAttribute("aria-pressed", "true");
   });
});

describe("creating the attempt", () => {
   it("never creates a second attempt from rapid clicks", async () => {
      const r = rig({ consent: { requiredVersion: TERMS, accepted: true } });
      render(r.ui());
      await screen.findByRole("button", { name: "Start practice" });
      fireEvent.click(within(card()).getByRole("radio", { name: "Senior" }));
      const start = within(card()).getByRole("button", { name: "Start practice" });
      // The rapid clicks must race the start itself, not the open-attempt read: wait for the control to go
      // live first, exactly as clickStart does, or a slow machine swallows every click before it and the pin
      // tests nothing.
      await waitFor(() => expect(start).not.toHaveAttribute("aria-disabled", "true"));
      fireEvent.click(start);
      fireEvent.click(start);
      fireEvent.click(start);
      await vi.waitFor(() => expect(push).toHaveBeenCalledTimes(1));
      expect(r.store.calls("create_attempt")).toHaveLength(1);
      expect(r.store.records.size).toBe(1);
   });

   it("retries a lost reply with the same idempotency key, so only one attempt exists", async () => {
      const r = rig({ consent: { requiredVersion: TERMS, accepted: true } });
      render(r.ui());
      await screen.findByRole("button", { name: "Start practice" });
      fireEvent.click(within(card()).getByRole("radio", { name: "Senior" }));
      // The server makes the attempt, then the reply is lost.
      const original = r.api.fetch;
      let lose = true;
      const fetchLosingFirst: typeof fetch = async (input, init) => {
         const response = await original(input, init);
         if (lose && (init?.method ?? "GET") === "POST" && String(input).endsWith("/me/practice/attempts")) {
            lose = false;
            throw new TypeError("reply lost");
         }
         return response;
      };
      cleanup();
      render(r.ui({ fetch: fetchLosingFirst }));
      await screen.findByRole("button", { name: "Start practice" });
      fireEvent.click(within(card()).getByRole("radio", { name: "Senior" }));
      await clickStart();
      await within(card()).findByText(/could not confirm that your attempt started/);
      expect(push).not.toHaveBeenCalled();
      await clickStart();
      await vi.waitFor(() => expect(push).toHaveBeenCalledTimes(1));
      const keys = r.store.calls("create_attempt").map((request) => request.headers["Idempotency-Key"]);
      expect(keys).toHaveLength(2);
      expect(keys[0]).toBe(keys[1]);
      expect(r.store.records.size).toBe(1);
   });

   it("says when the server refuses the seniority, and keeps the reader as it was", async () => {
      const r = rig({ consent: { requiredVersion: TERMS, accepted: true } });
      r.api.script("create_attempt", () => failure("validation_error", 422));
      render(r.ui());
      await screen.findByRole("button", { name: "Start practice" });
      fireEvent.click(within(card()).getByRole("radio", { name: "Senior" }));
      await clickStart();
      await within(card()).findByText("That bar is not available for this Problem. Choose another.");
      expect(push).not.toHaveBeenCalled();
   });

   it("points to the learner's attempts when the server's active-attempt limit is reached", async () => {
      const r = rig({ consent: { requiredVersion: TERMS, accepted: true } });
      r.api.script("create_attempt", () => failure("attempt_limit_reached", 409));
      render(r.ui());
      await screen.findByRole("button", { name: "Start practice" });
      fireEvent.click(within(card()).getByRole("radio", { name: "Senior" }));
      await clickStart();
      const link = await within(card()).findByRole("link", { name: "Your attempts" });
      expect(link).toHaveAttribute("href", "/practice/history");
      expect(link).toHaveAttribute("data-prefetch", "false");
   });
});

describe("a change of user", () => {
   it("asks the capability again for the new identity and shows nothing of the previous one", async () => {
      const r = rig();
      const bob = r.api.signIn("bob");
      const view = render(r.ui());
      await screen.findByRole("button", { name: "Start practice" });
      view.rerender(r.ui({ owner: "bob", getAccessToken: async () => bob }));
      await settle();
      await screen.findByRole("button", { name: "Start practice" });
      expect(r.api.requests.filter((request) => request.route === "capability").map((request) => request.token)).toEqual([r.token, bob]);
      view.rerender(r.ui({ owner: null, getAccessToken: async () => null }));
      expect(control()).not.toBeInTheDocument();
   });
});
