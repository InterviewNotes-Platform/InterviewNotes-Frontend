import type { ComponentProps } from "react";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { forgetItemStateAvailability } from "@/components/prepare/reader/itemStateAvailable";
import { ModuleView } from "@/components/catalog/ModuleView";
import { TrackCurriculum, TrackHeader } from "@/components/catalog/TrackCurriculum";
import { curriculumOf } from "@/lib/catalog/track";
import type { CatalogOutlineEntry, CatalogTrack } from "@/lib/catalog/types";
import { createPrepClient } from "@/lib/prep/client";
import { createFakePrepApi } from "@/lib/prep/fakeApi";
import { CompletionMarksProvider } from "./CompletionMarks";
import { cachedCompletion, forgetCompletions } from "./completionCache";
import { publishCompletion } from "./completionEvents";
import { ProgressBar } from "./ProgressBar";
import { CurrentStep } from "./StepMarks";

vi.mock("next/link", async () => {
   const { createElement } = await import("react");
   return { useLinkStatus: () => ({ pending: false }), default: ({ prefetch, ...props }: ComponentProps<"a"> & { prefetch?: boolean }) => createElement("a", { "data-prefetch": String(prefetch), ...props }) };
});

const BASE = "https://api.example.test";
const entry = (id: string): CatalogOutlineEntry => {
   const [type, slug] = id.split(".");
   return { id, type: type as CatalogOutlineEntry["type"], slug, title: `Title ${slug}`, access: "free", primary: true };
};
const track = (slug: string): CatalogTrack => ({
   id: `track.${slug}`,
   slug,
   title: "Track t",
   summary: "",
   modules: [
      { key: "one", title: "First", position: 1, items: [entry("lesson.a")] },
      { key: "two", title: "Second", position: 2, items: [entry("lesson.b"), entry("problem.p")] },
      { key: "three", title: "Third", position: 3, items: [entry("lesson.c")] },
   ],
});

async function view(done: string[], { slug = "t", signedIn = true } = {}) {
   const api = createFakePrepApi({ continuity: true });
   const token = signedIn ? api.signIn("ada") : null;
   const getAccessToken = async () => token;
   if (token) {
      const seed = createPrepClient({ baseUrl: BASE, getAccessToken, fetch: api.fetch });
      for (const id of done) await seed.updateItemState(id, { version: 0, completed: true });
   }
   const curriculum = curriculumOf(track(slug));
   render(
      <CompletionMarksProvider apiUrl={BASE} getAccessToken={getAccessToken} fetch={api.fetch}>
         <TrackHeader track={track(slug)} curriculum={curriculum} />
         <TrackCurriculum track={track(slug)} curriculum={curriculum} />
      </CompletionMarksProvider>
   );
   await act(async () => void (await new Promise((resolve) => setTimeout(resolve, 30))));
}
const column = (name: string) => screen.getByRole("group", { name });
const bar = () => screen.getByRole("progressbar", { name: "Track progress" });

beforeEach(() => {
   forgetItemStateAvailability();
   forgetCompletions();
});
afterEach(() => vi.restoreAllMocks());

describe("Track page progress (FE-3 §6.2)", () => {
   it("counts the Track and each Module, and names the next step as current", async () => {
      await view(["lesson.a", "lesson.b"]);
      await waitFor(() => expect(bar()).toHaveAttribute("aria-valuetext", "2 of 4 steps completed"));
      expect(screen.getByRole("link", { name: "Continue" })).toHaveAttribute("href", "/problems/p");
      expect(column("First")).toHaveTextContent("Module 1 · Complete");
      expect(column("Second")).toHaveTextContent("Module 2 · In progress · Current");
      expect(column("Third")).toHaveTextContent("Module 3 · Not started");
      expect(column("Second")).toHaveAttribute("data-current");
      expect(within(column("Second")).getByRole("link", { name: /Title p/ }).querySelector('[data-state="current"]')).toHaveTextContent("Current");
      expect(within(column("Second")).getByRole("progressbar", { name: "Module 2 progress" })).toHaveAttribute("aria-valuenow", "1");
   });

   it("says a finished Track is complete, and follows a completion reported on the page", async () => {
      await view(["lesson.a", "lesson.b", "problem.p"]);
      await waitFor(() => expect(bar()).toHaveAttribute("aria-valuenow", "3"));
      act(() => publishCompletion("lesson.c", true, "token-ada"));
      expect(screen.getByText("Track complete")).toBeInTheDocument();
      expect(screen.queryByRole("link", { name: /^(Continue|Start the Track)$/ })).not.toBeInTheDocument();
      expect(document.querySelector("[data-current]")).toBeNull();
   });

   it.each([
      ["a signed-out visitor", { signedIn: false }],
      ["a level-choice Track", { slug: "behavioral-interview-preparation" }],
   ])("shows %s no count, bar or standing", async (_who, options) => {
      await view([], options);
      expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
      expect(document.body.textContent).not.toMatch(/Your progress|Not started ·|Module 1 ·|%/);
   });
});

describe("progress count grammar", () => {
   it("uses the singular unit noun for one step or design", () => {
      render(
         <>
            <ProgressBar done={0} total={1} label="One step" />
            <ProgressBar done={0} total={1} label="One design" unit="design" />
            <ProgressBar done={0} total={2} label="Two designs" unit="design" />
         </>
      );
      expect(screen.getByRole("progressbar", { name: "One step" })).toHaveAttribute("aria-valuetext", "0 of 1 step completed");
      expect(screen.getByRole("progressbar", { name: "One design" })).toHaveAttribute("aria-valuetext", "0 of 1 design completed");
      expect(screen.getByRole("progressbar", { name: "Two designs" })).toHaveAttribute("aria-valuetext", "0 of 2 designs completed");
   });
});


describe("Module page current step (FE-3 §6.4)", () => {
   it("says Current on the learner's next step, ahead of Free", async () => {
      const api = createFakePrepApi({ continuity: true });
      const token = api.signIn("ada");
      const getAccessToken = async () => token;
      await createPrepClient({ baseUrl: BASE, getAccessToken, fetch: api.fetch }).updateItemState("lesson.a", { version: 0, completed: true });
      render(
         <CompletionMarksProvider apiUrl={BASE} getAccessToken={getAccessToken} fetch={api.fetch}>
            <ModuleView track={track("t")} index={1} summaries={null} />
         </CompletionMarksProvider>
      );
      const row = () => screen.getByRole("link", { name: /Title b/ });
      await waitFor(() => expect(row()).toHaveTextContent(/Current\s*Title b.*Current/));
      expect(row().querySelector('[data-state="current"]')).not.toBeNull();
   });

   it("counts only required worked designs in a design-first subdomain, not optional supporting Lessons", async () => {
      const api = createFakePrepApi({ continuity: true, completedList: true });
      const token = api.signIn("ada");
      const getAccessToken = async () => token;
      await createPrepClient({ baseUrl: BASE, getAccessToken, fetch: api.fetch }).updateItemState("problem.p", { version: 0, completed: true });
      render(
         <CompletionMarksProvider apiUrl={BASE} getAccessToken={getAccessToken} fetch={api.fetch}>
            <ModuleView track={track("genai-system-design")} index={1} summaries={null} />
         </CompletionMarksProvider>
      );
      await waitFor(() => expect(screen.getByText(/Subdomain 2 of 3/)).toHaveTextContent("1 of 1 done"));
      expect(screen.getByText(/Subdomain 2 of 3/)).not.toHaveTextContent("1 of 2 done");
   });
});

/** A signed-in learner against a backend without the completed list, so each step is read on its own. */
function perItem() {
   const api = createFakePrepApi({ continuity: true, completedList: false });
   const reads = () => api.requests.map(({ path }) => path.replace("/item-state/", "")).filter((path) => /^(lesson|problem)\./.test(path));
   return { api, reads, token: api.signIn("ada") };
}

describe("per-item fallback on a Module page (§10.2.1)", () => {
   it("asks for the Module's own steps before the rest of the Track, and still finds the next step in Track order", async () => {
      const { api, reads, token } = perItem();
      render(
         <CompletionMarksProvider apiUrl={BASE} getAccessToken={async () => token} fetch={api.fetch}>
            <CurrentStep trackSteps={["lesson.a", "lesson.b", "problem.p", "lesson.c"]} first={["lesson.c"]}>
               <span />
            </CurrentStep>
         </CompletionMarksProvider>
      );
      await waitFor(() => expect(reads()).toHaveLength(4));
      expect(reads()).toEqual(["lesson.c", "lesson.a", "lesson.b", "problem.p"]);
   });

   it("marks a later Module within the 60-read budget", async () => {
      const { api, reads, token } = perItem();
      const long = track("t");
      long.modules[0].items = Array.from({ length: 70 }, (_, n) => entry(`lesson.early${n}`));
      render(
         <CompletionMarksProvider apiUrl={BASE} getAccessToken={async () => token} fetch={api.fetch}>
            <ModuleView track={long} index={1} summaries={null} />
         </CompletionMarksProvider>
      );
      await waitFor(() => expect(reads()).toHaveLength(60));
      expect(reads().slice(0, 2)).toEqual(["lesson.b", "problem.p"]);
      expect(screen.getByRole("link", { name: /Title b/ }).querySelector('[data-state="incomplete"]')).not.toBeNull();
   });

   it("sends no read once another account is signed in, and files nothing", async () => {
      const { api, reads, token } = perItem();
      let session = token;
      const other = api.signIn("grace");
      const switching = (async (input, init) => {
         // The sign-in elsewhere lands after this page has bound its reads to ada.
         if (String(input).includes("/item-state/completed")) session = other;
         return api.fetch(input, init);
      }) as typeof fetch;
      render(
         <CompletionMarksProvider apiUrl={BASE} getAccessToken={async () => session} fetch={switching}>
            <ModuleView track={track("t")} index={1} summaries={null} />
         </CompletionMarksProvider>
      );
      await act(async () => void (await new Promise((resolve) => setTimeout(resolve, 50))));
      expect(reads()).toEqual([]);
      expect(cachedCompletion("lesson.b")).toBeUndefined();
   });
});
