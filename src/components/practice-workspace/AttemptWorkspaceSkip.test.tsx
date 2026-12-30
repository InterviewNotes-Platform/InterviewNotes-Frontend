import type { ComponentProps } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPracticeClient } from "@/lib/practice-workspace/client";
import { createFakePracticeApi } from "@/lib/practice-workspace/fakeApi";
import { installFakeAttempts } from "@/lib/practice-workspace/fakeAttempts";

vi.mock("next/link", async () => {
   const { createElement } = await import("react");
   return { default: ({ prefetch, ...props }: ComponentProps<"a"> & { prefetch?: boolean }) => createElement("a", { "data-prefetch": String(prefetch), ...props }) };
});
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
// No DiagramEditorLoader mock here: the skip link defect was DOM-order-dependent on the real diagram chrome
// (the closed settings disclosure holds a checkbox before any writing field), so the real editor must render.
// The same holds for the margin: the fold and the skip prepare must act on the real composition.

import { AttemptRoute } from "./AttemptRoute";
import { PracticeGate } from "./PracticeGate";

const API = "https://api.example.test";
const SD = "problem.llm-attribute-extraction-pipeline";

beforeEach(() => {
   vi.stubGlobal("matchMedia", (query: string) => ({ matches: false, media: query, addEventListener: () => undefined, removeEventListener: () => undefined }));
   vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => setTimeout(() => cb(0), 0));
   vi.stubGlobal("cancelAnimationFrame", (id: number) => clearTimeout(id));
   Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => {
   vi.unstubAllGlobals();
   vi.restoreAllMocks();
});

async function open() {
   const api = createFakePracticeApi();
   installFakeAttempts(api, { consent: { requiredVersion: "v1", accepted: true } });
   const token = api.signIn("ada");
   const client = createPracticeClient({ baseUrl: API, getAccessToken: async () => token, fetch: api.fetch });
   const created = await client.createAttempt({ content_id: SD, mode: "self", target_seniority: "senior" }, "seed-key-aaaaaaaaaaaa");
   if (created.status !== "ok") throw new Error("seed failed");
   render(
      <PracticeGate apiUrl={API} owner="ada" getAccessToken={async () => token} fetch={api.fetch}>
         <AttemptRoute attemptId={created.data.id} />
      </PracticeGate>,
   );
   await screen.findByRole("heading", { level: 1 });
}

const notesField = () => {
   const panel = document.getElementById("practice-notes-panel");
   return panel?.querySelector("textarea") ?? null;
};

describe("Skip to writing with the real diagram chrome", () => {
   it("lands focus in the stage's written field, not the settings checkbox that precedes it in the DOM", async () => {
      await open();
      // The real diagram is lazy: wait for its settings disclosure with the shortcuts checkbox, which sits in the DOM before any field.
      await vi.waitFor(() => expect(document.querySelector("details input[type=checkbox]")).not.toBeNull());
      const checkbox = document.querySelector("input[type=checkbox]");
      expect(checkbox).not.toBeNull();
      expect(notesField()).not.toBeNull();

      fireEvent.click(screen.getByRole("link", { name: "Skip to writing" }));
      expect(document.activeElement).toBe(notesField());
      expect(document.activeElement).not.toBe(checkbox);
   });

   it("opens a writing surface when every entry is closed, so the focus has somewhere to land", async () => {
      await open();
      await vi.waitFor(() => expect(document.querySelector("[data-margin-panel]")).not.toBeNull());
      // close the open entry: no written field exists in the margin at all
      const openEntryButton = document.querySelector("[data-margin-panel] button[aria-expanded=true]") as HTMLButtonElement;
      expect(openEntryButton).not.toBeNull();
      fireEvent.click(openEntryButton);
      expect(notesField()).toBeNull();

      fireEvent.click(screen.getByRole("link", { name: "Skip to writing" }));
      expect(document.activeElement).toBe(notesField());
   });

   it("answers with writing, not the outline search, when the margin is showing the Outline", async () => {
      await open();
      await vi.waitFor(() => expect(document.querySelector("[data-margin-panel]")).not.toBeNull());
      fireEvent.click(screen.getByRole("button", { name: "Outline" }));
      expect(document.querySelector("[data-margin-panel] input[type=search], [data-margin-panel] [role=searchbox]")).not.toBeNull();
      expect(notesField()).toBeNull();

      fireEvent.click(screen.getByRole("link", { name: "Skip to writing" }));
      expect(document.activeElement).toBe(notesField());
   });

   it("/ with a folded margin unfolds it into the Outline and focuses its search", async () => {
      await open();
      await vi.waitFor(() => expect(document.querySelector("[data-margin-panel]")).not.toBeNull());
      fireEvent.click(screen.getByRole("button", { name: "Fold the margin" }));
      expect(document.getElementById("practice-notes-panel")).toBeNull();

      const pane = document.querySelector(".react-flow__pane") as HTMLElement;
      expect(pane).not.toBeNull();
      fireEvent.keyDown(pane, { key: "/" });
      await vi.waitFor(() => expect(document.activeElement).toBe(document.querySelector("[data-margin-panel] input[type=search], [data-margin-panel] [role=searchbox]")));
   });

   it("unfolds a folded margin first, then lands focus in the written field", async () => {
      await open();
      // The real diagram is lazy: the margin arrives with it.
      await vi.waitFor(() => expect(document.querySelector("[data-margin-panel]")).not.toBeNull());
      fireEvent.click(screen.getByRole("button", { name: "Fold the margin" }));
      expect(document.getElementById("practice-notes-panel")).toBeNull();

      fireEvent.click(screen.getByRole("link", { name: "Skip to writing" }));
      expect(document.getElementById("practice-notes-panel")).not.toBeNull();
      expect(document.activeElement).toBe(notesField());
   });
});
