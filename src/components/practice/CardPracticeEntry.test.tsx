import type { ComponentProps } from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createFakePracticeApi } from "@/lib/practice-workspace/fakeApi";
import { installFakeAttempts } from "@/lib/practice-workspace/fakeAttempts";
import { PRACTICE_TERMS_VERSION } from "@/lib/practice-terms";

const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("next/link", async () => {
   const { createElement } = await import("react");
   return { default: ({ prefetch, ...props }: ComponentProps<"a"> & { prefetch?: boolean }) => createElement("a", { "data-prefetch": String(prefetch), ...props }) };
});

import { CardPracticeEntry, PracticeCardsProvider } from "./CardPracticeEntry";

const API = "https://api.example.test";
const CONTENT = "problem.llm-attribute-extraction-pipeline";
const OTHER = "problem.incident-handoff-summary";
const ALPHA = "Practise LLM attribute extraction";
const BETA = "Practise Incident handoff";

function rig(options: { signedOut?: boolean; enabled?: boolean; fetch?: typeof fetch; wrapFetch?: (base: typeof fetch) => typeof fetch } = {}) {
   const api = createFakePracticeApi({ enabled: options.enabled ?? true });
   installFakeAttempts(api, { consent: { requiredVersion: PRACTICE_TERMS_VERSION, accepted: true } });
   const token = api.signIn("ada");
   const owner = options.signedOut ? null : "ada";
   const fetchImpl = options.fetch ?? (options.wrapFetch ? options.wrapFetch(api.fetch) : api.fetch);
   const ui = (
      <PracticeCardsProvider apiUrl={API} owner={owner} getAccessToken={async () => (options.signedOut ? null : token)} fetch={fetchImpl}>
         <CardPracticeEntry contentId={CONTENT} title="LLM attribute extraction" />
         <CardPracticeEntry contentId={OTHER} title="Incident handoff" />
      </PracticeCardsProvider>
   );
   return { api, token, ui };
}

async function settle() {
   await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
   });
}

async function seedActive(api: ReturnType<typeof createFakePracticeApi>, token: string, contentId: string, key: string) {
   await api.fetch(`${API}/me/practice/attempts`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Idempotency-Key": key },
      body: JSON.stringify({ content_id: contentId, mode: "self", target_seniority: "senior" }),
   });
}

beforeEach(() => {
   vi.stubEnv("NEXT_PUBLIC_PRACTICE_ENABLED", "true");
   push.mockReset();
});
afterEach(() => vi.unstubAllEnvs());

describe("CardPracticeEntry", () => {
   it("asks nothing while the session owner is unknown, reads once when it arrives, and stops when it leaves", async () => {
      const api = createFakePracticeApi({ enabled: true });
      installFakeAttempts(api, { consent: { requiredVersion: PRACTICE_TERMS_VERSION, accepted: true } });
      const token = api.signIn("ada");
      const tree = (owner: string | null | undefined) => (
         <PracticeCardsProvider apiUrl={API} owner={owner} getAccessToken={async () => token} fetch={api.fetch}>
            <CardPracticeEntry contentId={CONTENT} title="LLM attribute extraction" />
         </PracticeCardsProvider>
      );
      const { rerender } = render(tree(undefined));
      await settle();
      expect(api.requests).toHaveLength(0);
      rerender(tree("ada"));
      await settle();
      const readsForUser = api.requests.filter((request) => request.route === "list_attempts").length;
      expect(readsForUser).toBe(1);
      await settle();
      const total = api.requests.length;
      rerender(tree(null));
      await settle();
      expect(api.requests.length).toBe(total);
   });

   it("the action row never swallows the card's own click: blank space passes through to the title link", async () => {
      const { ui } = rig();
      render(ui);
      await settle();
      const button = await screen.findAllByRole("button", { name: /^Practise / });
      const row = button[0].closest("div");
      expect(row).toHaveClass("pointer-events-none");
      expect(button[0]).toHaveClass("pointer-events-auto");
   });

   it("renders nothing for a signed-out visitor and asks nothing", async () => {
      const { ui, api } = rig({ signedOut: true });
      render(ui);
      await settle();
      expect(screen.queryByRole("button", { name: /Practise|Checking/ })).not.toBeInTheDocument();
      expect(screen.queryByRole("link", { name: /Resume practice/ })).not.toBeInTheDocument();
      expect(api.requests).toHaveLength(0);
   });

   it("renders nothing with the frontend flag off and asks nothing", async () => {
      vi.stubEnv("NEXT_PUBLIC_PRACTICE_ENABLED", "false");
      const { ui, api } = rig();
      render(ui);
      await settle();
      expect(screen.queryByRole("button", { name: /Practise/ })).not.toBeInTheDocument();
      expect(api.requests).toHaveLength(0);
   });

   it("offers no action on any card while the list read is still pending", async () => {
      const { api } = rig();
      const slow: typeof fetch = (input, init) =>
         new Promise((resolve, reject) => {
            const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
            if (url.includes("/me/practice/attempts") && (!init?.method || init.method === "GET")) return; // never answers
            void api.fetch(input as never, init as never).then(resolve, reject);
         }) as never;
      const { ui } = rig({ fetch: slow });
      render(ui);
      await settle();
      expect(screen.queryByRole("button", { name: /Practise/ })).not.toBeInTheDocument();
      expect(screen.queryByRole("link", { name: /Resume practice/ })).not.toBeInTheDocument();
      expect(api).toBeTruthy();
   });

   it("offers no action on any card when the service answers that practice is off", async () => {
      const { ui } = rig({ enabled: false });
      render(ui);
      await settle();
      await settle();
      expect(screen.queryByRole("button", { name: /Practise/ })).not.toBeInTheDocument();
      expect(screen.queryByRole("link", { name: /Resume practice/ })).not.toBeInTheDocument();
   });

   it("asks for at most 50 attempts a page and follows the cursor", async () => {
      const { ui, api, token } = rig();
      for (let index = 0; index < 55; index += 1) await seedActive(api, token, index % 2 ? CONTENT : OTHER, `page-seed-${index}`);
      api.requests.length = 0;
      render(ui);
      await screen.findAllByRole("link", { name: /Resume practice/ });
      const reads = api.requests.filter((request) => request.route === "list_attempts");
      expect(reads.length).toBeGreaterThan(1);
      for (const read of reads) expect(Number(read.query.limit)).toBeLessThanOrEqual(50);
   });

   it("the fake list refuses a limit over 50 as the real service does", async () => {
      const { api, token } = rig();
      const response = await api.fetch(`${API}/me/practice/attempts?limit=51`, { headers: { Authorization: `Bearer ${token}` } });
      expect(response.status).toBe(422);
   });

   it("reads the active attempts once for the whole list, and a card with one offers Resume straight into the workspace", async () => {
      const { ui, api, token } = rig();
      await seedActive(api, token, CONTENT, "card-test-seed-aaaaaaa");
      api.requests.length = 0;
      render(ui);
      const resume = await screen.findByRole("link", { name: "Resume practice: LLM attribute extraction" });
      expect(resume.getAttribute("href")).toMatch(/^\/practice\/attempts\//);
      // Exactly one list read covers both cards; no per-card capability check happens on render.
      expect(api.requests.filter((request) => request.route === "list_attempts")).toHaveLength(1);
      expect(api.requests.filter((request) => request.route === "capability")).toHaveLength(0);
      // The other card offers the start action, not a second resume, each named by its Problem.
      expect(screen.getAllByRole("link", { name: /Resume practice/ })).toHaveLength(1);
      expect(screen.getByRole("button", { name: BETA })).toBeInTheDocument();
   });

   it("with two open attempts on one Problem, Resume opens the one updated most recently, whatever the list order", async () => {
      const { api, token } = rig();
      await seedActive(api, token, CONTENT, "card-test-seed-bbbbbbb");
      api.requests.length = 0;
      const wrapFetch = (base: typeof fetch): typeof fetch => {
         return async (input, init) => {
            const response = await base(input as never, init);
            const url = String(input);
            if (!url.includes("/me/practice/attempts") || !url.includes("status=active")) return response;
            const body = await response.clone().json().catch(() => null);
            if (!body || !Array.isArray(body.items)) return response;
            // Script two open attempts on the same Problem, cloning the seeded row: the older one listed first.
            const seeded = body.items.find((item: { content_id?: string }) => item.content_id === CONTENT);
            if (!seeded) return response;
            const newer = { ...seeded, id: "att-newer", stages_done: 3, updated_at: "2026-12-20T12:00:00.000Z" };
            const older = { ...seeded, id: "att-older", stages_done: 1, updated_at: "2026-12-20T09:00:00.000Z" };
            body.items = [older, newer, ...body.items.filter((item: { content_id?: string }) => item.content_id !== CONTENT)];
            return new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
         };
      };
      const ui2 = (
         <PracticeCardsProvider apiUrl={API} owner="ada" getAccessToken={async () => token} fetch={wrapFetch(api.fetch)}>
            <CardPracticeEntry contentId={CONTENT} title="LLM attribute extraction" />
         </PracticeCardsProvider>
      );
      render(ui2);
      const resume = await screen.findByRole("link", { name: "Resume practice: LLM attribute extraction" });
      expect(resume.getAttribute("href")).toBe("/practice/attempts/att-newer");
   });

   it("checks capability only when Practise is clicked, then opens the start dialog with the server's seniorities", async () => {
      const { ui, api } = rig();
      render(ui);
      await settle();
      expect(api.requests.filter((request) => request.route === "capability")).toHaveLength(0);

      fireEvent.click(screen.getAllByRole("button", { name: ALPHA })[0]);
      expect(await screen.findByRole("dialog")).toBeInTheDocument();
      expect(screen.getByText("Practise against the bar for")).toBeInTheDocument();
      expect(screen.getByRole("radio", { name: /Senior/ })).toBeInTheDocument();
      expect(api.requests.filter((request) => request.route === "capability")).toHaveLength(1);
   });

   it("announces the check to screen readers while it runs", async () => {
      const { ui } = rig({
         wrapFetch: (base) => (input, init) => (String(input).includes("/capability") ? new Promise<Response>(() => {}) : base(input, init)),
      });
      render(ui);
      await settle();
      fireEvent.click(screen.getAllByRole("button", { name: ALPHA })[0]);
      const announcement = await screen.findByText("Checking whether you can practise this Problem…");
      expect(announcement.closest("[role=status]")).not.toBeNull();
   });

   it("says in place when the Problem is not released for practice, as a live status with the button kept for focus", async () => {
      const { ui, api } = rig();
      api.script("capability", { status: 200, body: { practice_available: true, practice_ready: false, ai_available: false, voice_available: false, plan: "free", consent: { practice_data: "accepted", practice_ai: "accepted" }, limits: null } });
      render(ui);
      await settle();
      fireEvent.click(screen.getAllByRole("button", { name: ALPHA })[0]);
      const status = await screen.findByText("Practice is not available for this Problem yet.");
      expect(status.closest("[role=status]")).not.toBeNull();
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      // The button stays mounted, inert, so keyboard focus never drops off the card.
      const button = screen.getAllByRole("button", { name: ALPHA })[0];
      expect(button).toHaveAttribute("aria-disabled", "true");
   });

   it("says when the check failed and offers the action again", async () => {
      const { ui, api } = rig();
      render(ui);
      await settle();
      api.failNext("network");
      fireEvent.click(screen.getAllByRole("button", { name: ALPHA })[0]);
      expect(await screen.findByText("The check failed; try again.")).toBeInTheDocument();
      expect(screen.getByText("The check failed; try again.").closest("[role=status]")).not.toBeNull();
      fireEvent.click(screen.getAllByRole("button", { name: ALPHA })[0]);
      expect(await screen.findByRole("dialog")).toBeInTheDocument();
   });

   it("with the list read failed, the click first asks for the Problem's own active attempt and offers Resume instead of a second start", async () => {
      const { api, token } = rig();
      await seedActive(api, token, CONTENT, "failed-list-seed-bbbbbbb");
      // A list read that only fails without a content filter: the page's one batched read fails, the per-Problem one answers.
      const selective: typeof fetch = (async (input: never, init: never) => {
         const url = typeof input === "string" ? input : String(input);
         if (url.includes("/me/practice/attempts") && (!init || !(init as { method?: string }).method || (init as { method?: string }).method === "GET") && !url.includes("content_id")) {
            return new Response(JSON.stringify({ error: { code: "upstream" } }), { status: 502 });
         }
         return api.fetch(input, init);
      }) as never;
      const { ui } = rig({ fetch: selective });
      render(ui);
      await settle();
      await settle();
      // No Resume yet: the batched read failed, so the card does not know.
      expect(screen.queryByRole("link", { name: /Resume practice/ })).not.toBeInTheDocument();
      fireEvent.click(screen.getAllByRole("button", { name: ALPHA })[0]);
      const resume = await screen.findByRole("link", { name: "Resume practice: LLM attribute extraction" });
      expect(resume.getAttribute("href")).toMatch(/^\/practice\/attempts\//);
      expect(api.requests.filter((request) => request.route === "capability")).toHaveLength(0);
   });

   it("a resume card says the progress in words, straight from the attempts list", async () => {
      const { api, token, ui } = rig();
      await seedActive(api, token, CONTENT, "prog-1");
      render(ui);
      await settle();
      await settle();
      expect(await screen.findByText(/In progress · \d+ of \d+ stages done/)).toBeTruthy();
   });

   it("a Premium Problem renders no practice action at all — decided on render, nothing requested", async () => {
      const api = createFakePracticeApi({ enabled: true });
      installFakeAttempts(api, { consent: { requiredVersion: PRACTICE_TERMS_VERSION, accepted: true } });
      const token = api.signIn("ada");
      render(
         <PracticeCardsProvider apiUrl={API} owner="ada" getAccessToken={async () => token} fetch={api.fetch}>
            <CardPracticeEntry contentId={CONTENT} title="LLM attribute extraction" access="premium" />
         </PracticeCardsProvider>
      );
      await settle();
      await settle();
      expect(screen.queryByRole("button", { name: ALPHA })).toBeNull();
      expect(screen.queryByText("Resume practice")).toBeNull();
      // Nothing is requested for a Premium card at all: no capability check, ever.
      expect(api.requests.filter((request) => request.route === "capability")).toHaveLength(0);
   });

   it.each([
      ["the capability answer is unauthenticated", "capability" as const],
      ["the attempts read answers unauthenticated after the click", "list_attempts" as const],
   ])("a session that has ended says so in place, the button kept for focus: %s", async (_name, route) => {
      const { ui, api } = rig();
      api.script(route, { status: 401, body: { error: { code: "unauthenticated" } } });
      render(ui);
      await settle();
      await settle();
      fireEvent.click(screen.getAllByRole("button", { name: ALPHA })[0]);
      const text = await screen.findByText("Your session has ended. Sign in again to start practice.");
      expect(text.closest("[role=status]")).not.toBeNull();
      // The button stays mounted, inert, so keyboard focus never drops off the card.
      expect(screen.getAllByRole("button", { name: ALPHA })[0]).toHaveAttribute("aria-disabled", "true");
   });

   it("practice switched off for everyone says not available right now, never for your account", async () => {
      const { ui, api } = rig();
      // The capability answer after the click is `disabled`: the service is off for everyone, not for this learner.
      api.script("capability", { status: 403, body: { code: "practice_disabled", detail: "practice is switched off" } });
      render(ui);
      await settle();
      await settle();
      fireEvent.click(screen.getAllByRole("button", { name: ALPHA })[0]);
      expect(await screen.findByText("Practice is not available right now.")).toBeInTheDocument();
      expect(screen.queryByText(/for your account/)).toBeNull();
      expect(screen.getAllByRole("button", { name: ALPHA })[0]).toHaveAttribute("aria-disabled", "true");
   });

});
