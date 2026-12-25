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

function rig(options: { signedOut?: boolean } = {}) {
   const api = createFakePracticeApi();
   installFakeAttempts(api, { consent: { requiredVersion: PRACTICE_TERMS_VERSION, accepted: true } });
   const token = api.signIn("ada");
   const owner = options.signedOut ? null : "ada";
   const ui = (
      <PracticeCardsProvider apiUrl={API} owner={owner} getAccessToken={async () => (options.signedOut ? null : token)} fetch={api.fetch}>
         <CardPracticeEntry contentId={CONTENT} />
         <CardPracticeEntry contentId={OTHER} />
      </PracticeCardsProvider>
   );
   return { api, token, ui };
}

async function settle() {
   await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
   });
}

beforeEach(() => {
   vi.stubEnv("NEXT_PUBLIC_PRACTICE_ENABLED", "true");
   push.mockReset();
});
afterEach(() => vi.unstubAllEnvs());

describe("CardPracticeEntry", () => {
   it("renders nothing for a signed-out visitor and asks nothing", async () => {
      const { ui, api } = rig({ signedOut: true });
      render(ui);
      await settle();
      expect(screen.queryByRole("button", { name: /Practise|Checking/ })).not.toBeInTheDocument();
      expect(screen.queryByRole("link", { name: "Resume practice" })).not.toBeInTheDocument();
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

   it("reads the active attempts once for the whole list, and a card with one offers Resume straight into the workspace", async () => {
      const { ui, api, token } = rig();
      // An active attempt on CONTENT, made directly in the service.
      await api.fetch(`${API}/me/practice/attempts`, {
         method: "POST",
         headers: { Authorization: `Bearer ${token}`, "Idempotency-Key": "card-test-seed-aaaaaaa" },
         body: JSON.stringify({ content_id: CONTENT, mode: "self", target_seniority: "senior" }),
      });
      api.requests.length = 0;
      render(ui);
      const resume = await screen.findByRole("link", { name: "Resume practice" });
      expect(resume.getAttribute("href")).toMatch(/^\/practice\/attempts\//);
      // Exactly one list read covers both cards; no per-card capability check happens on render.
      expect(api.requests.filter((request) => request.route === "list_attempts")).toHaveLength(1);
      expect(api.requests.filter((request) => request.route === "capability")).toHaveLength(0);
      // The other card offers the start action, not a second resume.
      expect(screen.getAllByRole("link", { name: "Resume practice" })).toHaveLength(1);
      expect(screen.getByRole("button", { name: "Practise" })).toBeInTheDocument();
   });

   it("checks capability only when Practise is clicked, then opens the start dialog with the server's seniorities", async () => {
      const { ui, api } = rig();
      render(ui);
      await settle();
      expect(api.requests.filter((request) => request.route === "capability")).toHaveLength(0);

      fireEvent.click(screen.getAllByRole("button", { name: "Practise" })[0]);
      expect(await screen.findByRole("dialog")).toBeInTheDocument();
      expect(screen.getByText("Practise against the bar for")).toBeInTheDocument();
      expect(screen.getByRole("radio", { name: /Senior/ })).toBeInTheDocument();
      expect(api.requests.filter((request) => request.route === "capability")).toHaveLength(1);
   });

   it("says in place when the Problem is not released for practice", async () => {
      const { ui, api } = rig();
      api.script("capability", { status: 200, body: { practice_available: true, practice_ready: false, ai_available: false, voice_available: false, plan: "free", consent: { practice_data: "accepted", practice_ai: "accepted" }, limits: null } });
      render(ui);
      await settle();
      fireEvent.click(screen.getAllByRole("button", { name: "Practise" })[0]);
      expect(await screen.findAllByText("Practice is not available for this Problem yet.")).not.toHaveLength(0);
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
   });

   it("says when the check failed and offers the action again", async () => {
      const { ui, api } = rig();
      render(ui);
      await settle();
      api.failNext("network");
      fireEvent.click(screen.getAllByRole("button", { name: "Practise" })[0]);
      expect(await screen.findByText("The check failed; try again.")).toBeInTheDocument();
      fireEvent.click(screen.getAllByRole("button", { name: "Practise" })[0]);
      expect(await screen.findByRole("dialog")).toBeInTheDocument();
   });
});
