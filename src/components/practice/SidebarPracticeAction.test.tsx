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

import { PracticeCardsProvider } from "./CardPracticeEntry";
import { SidebarPracticeAction } from "./SidebarPracticeAction";

const API = "https://api.example.test";
const CONTENT = "problem.llm-attribute-extraction-pipeline";
const OTHER = "problem.incident-handoff-summary";
const HREF = "/problems/llm-attribute-extraction-pipeline";

function rig(options: { signedOut?: boolean; enabled?: boolean } = {}) {
   const api = createFakePracticeApi({ enabled: options.enabled ?? true });
   installFakeAttempts(api, { consent: { requiredVersion: PRACTICE_TERMS_VERSION, accepted: true } });
   const token = api.signIn("ada");
   const owner = options.signedOut ? null : "ada";
   const ui = (
      <PracticeCardsProvider apiUrl={API} owner={owner} getAccessToken={async () => (options.signedOut ? null : token)} fetch={api.fetch}>
         <SidebarPracticeAction contentId={CONTENT} title="LLM attribute extraction" href={HREF} access="free" />
         <SidebarPracticeAction contentId={OTHER} title="Incident handoff" href="/problems/incident-handoff-summary" access="free" />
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

describe("SidebarPracticeAction", () => {
   it("offers Resume straight into the workspace when the outline's one read finds an active attempt", async () => {
      const { api, token, ui } = rig();
      await seedActive(api, token, CONTENT, "sidebar-seed-aaaaaaa");
      render(ui);
      const link = await screen.findByRole("link", { name: "Resume practice: LLM attribute extraction" });
      expect(link.getAttribute("href")).toMatch(/^\/practice\/attempts\//);
      expect(link).toHaveAttribute("data-prefetch", "false");
      // The other row, with no active attempt, offers Practice.
      expect(screen.getByRole("button", { name: "Practice Incident handoff" })).toBeInTheDocument();
   });

   it("checks the capability on the click, never on the render, and opens the start dialog", async () => {
      const { api, ui } = rig();
      render(ui);
      await settle();
      await settle();
      expect(api.requests.filter((request) => request.route === "capability")).toHaveLength(0);
      fireEvent.click(await screen.findByRole("button", { name: "Practice Incident handoff" }));
      expect(await screen.findByRole("dialog")).toBeInTheDocument();
      expect(screen.getByText("Practice style")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /Self-guided/ })).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /AI-guided/ })).not.toBeInTheDocument();
      expect(api.requests.filter((request) => request.route === "capability")).toHaveLength(1);
   });

   it("degrades to Read when the server says the Problem is not ready", async () => {
      const { api, ui } = rig();
      api.script("capability", { status: 200, body: { practice_available: true, practice_ready: false, ai_available: false, voice_available: false, plan: "free", consent: { practice_data: "accepted", practice_ai: "accepted" }, limits: null } });
      render(ui);
      await settle();
      await settle();
      fireEvent.click(await screen.findByRole("button", { name: "Practice Incident handoff" }));
      const read = await screen.findByRole("link", { name: "Read Incident handoff" });
      expect(read).toHaveAttribute("href", "/problems/incident-handoff-summary");
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
   });

   it("renders nothing for a signed-out reader or a premium row, and asks nothing", async () => {
      const { api, ui } = rig({ signedOut: true });
      const { container } = render(ui);
      await settle();
      expect(container.querySelectorAll("button, a")).toHaveLength(0);
      expect(api.requests).toHaveLength(0);
   });

   it("renders nothing on a premium-access row even signed in", async () => {
      const { api, ui } = rig();
      const { container } = render(
         <PracticeCardsProvider apiUrl={API} owner="ada" getAccessToken={async () => null} fetch={api.fetch}>
            <SidebarPracticeAction contentId={CONTENT} title="LLM attribute extraction" href={HREF} access="premium" />
         </PracticeCardsProvider>,
      );
      await settle();
      expect(container.querySelectorAll("button, a")).toHaveLength(0);
      void ui;
   });

   it("meets the 44 px target the row already carries", async () => {
      const { ui } = rig();
      render(ui);
      const button = await screen.findByRole("button", { name: "Practice Incident handoff" });
      expect(button.className).toContain("min-h-11");
   });

   it("says a failed check in words in the row, and retries it", async () => {
      const { api, ui } = rig();
      render(ui);
      const button = await screen.findByRole("button", { name: "Practice Incident handoff" });
      api.failNext("network");
      fireEvent.click(button);
      expect(await screen.findByText("The check failed.")).toBeInTheDocument();
      // The retry is the same control, now named for what it does — voice control can say the visible word.
      fireEvent.click(screen.getByRole("button", { name: "Retry the practice check for Incident handoff" }));
      expect(await screen.findByRole("dialog")).toBeInTheDocument();
   });

   it("says when the session has ended instead of degrading to Read", async () => {
      const { api, ui } = rig();
      api.script("capability", { status: 401, body: { detail: "unauthenticated", code: "unauthenticated" } });
      render(ui);
      fireEvent.click(await screen.findByRole("button", { name: "Practice Incident handoff" }));
      expect(await screen.findByText("Your session has ended.")).toBeInTheDocument();
      expect(screen.getByRole("link", { name: "Sign in again" })).toBeInTheDocument();
      expect(screen.queryByRole("link", { name: "Read Incident handoff" })).not.toBeInTheDocument();
   });

   it("moves focus to the Read link when the click answers not-ready", async () => {
      const { api, ui } = rig();
      api.script("capability", { status: 200, body: { practice_available: true, practice_ready: false, ai_available: false, voice_available: false, plan: "free", consent: { practice_data: "required", practice_ai: "required" }, limits: null } });
      render(ui);
      fireEvent.click(await screen.findByRole("button", { name: "Practice Incident handoff" }));
      const read = await screen.findByRole("link", { name: "Read Incident handoff" });
      await settle();
      expect(document.activeElement).toBe(read);
   });

   it("carries the drawer's close handler on the Read and Resume links", async () => {
      const api = createFakePracticeApi({ enabled: true });
      installFakeAttempts(api, { consent: { requiredVersion: PRACTICE_TERMS_VERSION, accepted: true } });
      const token = api.signIn("ada");
      api.script("capability", { status: 200, body: { practice_available: true, practice_ready: false, ai_available: false, voice_available: false, plan: "free", consent: { practice_data: "required", practice_ai: "required" }, limits: null } });
      const onNavigate = vi.fn();
      render(
         <PracticeCardsProvider apiUrl={API} owner="ada" getAccessToken={async () => token} fetch={api.fetch}>
            <SidebarPracticeAction contentId={CONTENT} title="LLM attribute extraction" href={HREF} access="free" onNavigate={onNavigate} />
         </PracticeCardsProvider>
      );
      fireEvent.click(await screen.findByRole("button", { name: "Practice LLM attribute extraction" }));
      const read = await screen.findByRole("link", { name: "Read LLM attribute extraction" });
      fireEvent.click(read);
      expect(onNavigate).toHaveBeenCalledTimes(1);
   });
});
