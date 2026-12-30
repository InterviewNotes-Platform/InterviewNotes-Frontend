import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPrepClient } from "@/lib/prep/client";
import { createFakePrepApi } from "@/lib/prep/fakeApi";
import type { Story } from "@/lib/prep/types";
import { NewStory } from "./NewStory";
import { StoryEditor } from "./StoryEditor";

/**
 * The story-form draft recovery contract tests: typed text restored after a reload with the restore notice,
 * discard reverting to the saved record, the draft consumed on a successful save, the moved-on draft producing the
 * keep-mine / load-saved choice with nothing discarded silently, the two-tab conflict choice, and keyboard-only
 * completion of restore and discard.
 */

const nav = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => nav }));

const API = "https://api.example.test";

let api: ReturnType<typeof createFakePrepApi>;
let token: string;

beforeEach(() => {
   nav.push.mockReset();
   api = createFakePrepApi();
   token = api.signIn("user-1");
});
afterEach(() => {
   vi.restoreAllMocks();
});

const clientFor = (userToken: string) => createPrepClient({ baseUrl: API, getAccessToken: async () => userToken, fetch: api.fetch });

async function seed(): Promise<Story> {
   const result = await clientFor(token).createStory({ title: "Migration", framework: "star", year: 2024, tags: [], fields: { situation: "Old stack" } });
   if (result.status !== "ok") throw new Error("seed failed");
   return result.data;
}

// Real timers: the debounce is the answer editor's 1.5 s, so each autosave assertion waits it out.
async function advance(ms: number) {
   await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, ms));
   });
}

const draftPayload = (base: number | null, title: string) => ({
   base_version: base,
   title,
   year: "2023",
   framework: "star",
   notes: "draft notes",
   fields: { situation: "Draft situation", task: "", action: "", result: "" },
   tags: [],
});

async function putDraft(key: string, payload: Record<string, unknown>) {
   const result = await clientFor(token).putDraft(key, { schema_version: "in.prep-draft/1", payload, version: 0 });
   if (result.status !== "ok") throw new Error("draft seed failed");
   return result.data;
}

const draftGets = (key: string) => api.requests.filter(({ method, path }) => method === "GET" && path.includes(encodeURIComponent(key)));
const draftPuts = () => api.requests.filter(({ method, path }) => method === "PUT" && path.includes("/preparation/drafts/"));
const draftDeletes = () => api.requests.filter(({ method, path }) => method === "DELETE" && path.includes("/preparation/drafts/"));

describe("restoring an existing story's draft", () => {
   it("restores the typed text after a reload with the restore notice", async () => {
      const story = await seed();
      await putDraft(`story:${story.id}`, draftPayload(story.version, "Draft title"));
      api.requests.length = 0;

      render(<StoryEditor apiUrl={API} storyId={story.id} getAccessToken={async () => token} fetch={api.fetch} />);
      // The reload: the form opens on the saved record and the draft restores over it.
      await screen.findByText("An unsaved draft was restored.");
      expect(screen.getByLabelText(/^Title/)).toHaveValue("Draft title");
      expect(screen.getByLabelText("Situation")).toHaveValue("Draft situation");
      expect(screen.getByText("An unsaved draft was restored.")).toBeInTheDocument();
   });

   it("restores nothing when no draft exists and shows no notice", async () => {
      const story = await seed();
      render(<StoryEditor apiUrl={API} storyId={story.id} getAccessToken={async () => token} fetch={api.fetch} />);
      expect(await screen.findByLabelText(/^Title/)).toHaveValue("Migration");
      expect(screen.queryByText("An unsaved draft was restored.")).not.toBeInTheDocument();
   });

   it("discard reverts to the saved record and deletes the draft", async () => {
      const story = await seed();
      await putDraft(`story:${story.id}`, draftPayload(story.version, "Draft title"));
      render(<StoryEditor apiUrl={API} storyId={story.id} getAccessToken={async () => token} fetch={api.fetch} />);
      await screen.findByText("An unsaved draft was restored.");
      expect(screen.getByLabelText(/^Title/)).toHaveValue("Draft title");

      api.requests.length = 0;
      fireEvent.click(screen.getByRole("button", { name: "Discard draft" }));
      expect(await screen.findByLabelText(/^Title/)).toHaveValue("Migration");
      expect(screen.getByLabelText("Situation")).toHaveValue("Old stack");
      await advance(1);
      expect(draftDeletes().length).toBeGreaterThan(0);
      const remaining = await clientFor(token).getDraft(`story:${story.id}`);
      expect(remaining.status).toBe("notFound");
   });

   it("writes the draft ambiently as the reader types and consumes it on the successful save", async () => {
      const story = await seed();
      render(<StoryEditor apiUrl={API} storyId={story.id} getAccessToken={async () => token} fetch={api.fetch} />);
      await screen.findByRole("button", { name: "Save changes" });
      await advance(100); // the probe settles

      fireEvent.change(screen.getByLabelText(/^Title/), { target: { value: "New title" } });
      await advance(1600);
      expect(draftPuts().length).toBeGreaterThan(0);
      const lastPut = draftPuts().at(-1)!;
      expect((lastPut.body as { payload: { base_version: number; title: string } }).payload.base_version).toBe(story.version);
      expect((lastPut.body as { payload: { title: string } }).payload.title).toBe("New title");

      api.requests.length = 0;
      fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
      await screen.findByText((_, el) => el?.getAttribute("data-slot") === "save-status" && /Saved/.test(el.textContent ?? ""), {}, { timeout: 3000 });
      const patch = api.requests.find(({ method }) => method === "PATCH");
      expect((patch?.body as { source_draft_version?: number }).source_draft_version).toBeGreaterThan(0);
      const remaining = await clientFor(token).getDraft(`story:${story.id}`);
      expect(remaining.status).toBe("notFound");
   });

   it("keeps protecting text typed after the first successful save, across a reload", async () => {
      const story = await seed();
      const { unmount } = render(<StoryEditor apiUrl={API} storyId={story.id} getAccessToken={async () => token} fetch={api.fetch} />);
      await screen.findByRole("button", { name: "Save changes" });
      await advance(100);

      // The first sitting: typed, written out, saved — the save consumes the draft.
      fireEvent.change(screen.getByLabelText(/^Title/), { target: { value: "First" } });
      await advance(1600);
      expect(draftPuts().length).toBeGreaterThan(0);
      fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
      await screen.findByText((_, el) => el?.getAttribute("data-slot") === "save-status" && /Saved/.test(el.textContent ?? ""), {}, { timeout: 3000 });
      expect((await clientFor(token).getDraft(`story:${story.id}`)).status).toBe("notFound");

      // The second sitting in the same editor: typing again is protected again — the draft state did not go stale.
      api.requests.length = 0;
      fireEvent.change(screen.getByLabelText(/^Title/), { target: { value: "Second" } });
      await advance(1700);
      expect(draftPuts().length).toBeGreaterThan(0);
      const recreated = await clientFor(token).getDraft(`story:${story.id}`);
      expect(recreated.status).toBe("ok");
      if (recreated.status === "ok") expect(recreated.data.payload.title).toBe("Second");

      // The reload: the post-save text is what restores.
      unmount();
      render(<StoryEditor apiUrl={API} storyId={story.id} getAccessToken={async () => token} fetch={api.fetch} />);
      await screen.findByText("An unsaved draft was restored.");
      expect(screen.getByLabelText(/^Title/)).toHaveValue("Second");
   });

   it("a save slower than the debounce: no draft write lands behind the save and nothing saved is offered back", async () => {
      const story = await seed();
      // Every draft write is slow enough to still be in flight when the save is clicked, and the save itself is slow.
      const slowFetch: typeof globalThis.fetch = async (input, init) => {
         const method = (init?.method ?? "GET").toUpperCase();
         const response = await api.fetch(input, init);
         // The request is recorded and answered at once; the response reaches the editor slowly, so the write
         // (or the save) is in flight from the editor's side for the delay.
         if (method === "PUT" || method === "PATCH") await new Promise((resolve) => setTimeout(resolve, 2500));
         return response;
      };
      const { unmount } = render(<StoryEditor apiUrl={API} storyId={story.id} getAccessToken={async () => token} fetch={slowFetch} />);
      await screen.findByRole("button", { name: "Save changes" });
      await advance(100);

      fireEvent.change(screen.getByLabelText(/^Title/), { target: { value: "Typed" } });
      // Wait out the debounce so the ambient write is in flight, then save while it is.
      await advance(1600);
      expect(draftPuts().length).toBe(1);
      fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
      // The save is slower than the write: during it, no second write may land behind it.
      await advance(2800);
      expect(draftPuts().length).toBe(1);
      // The patch carries the version the in-flight write settled at, not the pre-write one.
      await screen.findByText((_, el) => el?.getAttribute("data-slot") === "save-status" && /Saved/.test(el.textContent ?? ""), {}, { timeout: 4000 });
      const patch = api.requests.find(({ method }) => method === "PATCH");
      expect((patch?.body as { source_draft_version?: number }).source_draft_version).toBeGreaterThan(0);

      // The reload: the draft was consumed exactly, so nothing is offered back and the saved text stands.
      unmount();
      render(<StoryEditor apiUrl={API} storyId={story.id} getAccessToken={async () => token} fetch={api.fetch} />);
      expect(await screen.findByLabelText(/^Title/)).toHaveValue("Typed");
      expect(screen.queryByText("An unsaved draft was restored.")).not.toBeInTheDocument();
      expect(screen.queryByText(/this story was saved elsewhere after the draft was written/)).not.toBeInTheDocument();
   });

   it("a successful create never writes the just-saved text back while the form is still leaving", async () => {
      render(<NewStory apiUrl={API} getAccessToken={async () => token} fetch={api.fetch} />);
      await screen.findByRole("button", { name: "Create story" });
      await advance(100);
      fireEvent.change(screen.getByLabelText(/^Title/), { target: { value: "Saved at create" } });
      await advance(1600);
      expect(draftPuts().length).toBeGreaterThan(0);

      api.requests.length = 0;
      fireEvent.click(screen.getByRole("button", { name: "Create story" }));
      // The navigation is mocked, so the form stays mounted exactly as a slow route change leaves it.
      await advance(2600);
      expect(draftPuts().length).toBe(0);
      expect((await clientFor(token).getDraft("story:new")).status).toBe("notFound");
   });

   it("saving while the moved-on choice is showing consumes nothing and keeps the held draft", async () => {
      const story = await seed();
      await putDraft(`story:${story.id}`, draftPayload(story.version, "Held draft"));
      await clientFor(token).updateStory(story.id, { version: story.version, title: "Saved elsewhere" });

      render(<StoryEditor apiUrl={API} storyId={story.id} getAccessToken={async () => token} fetch={api.fetch} />);
      await screen.findByText(/this story was saved elsewhere after the draft was written/);

      // The learner types and saves without choosing: the undecided draft must survive the save untouched.
      fireEvent.change(screen.getByLabelText(/^Title/), { target: { value: "Typed over the saved record" } });
      await advance(1700);
      fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
      await screen.findByText((_, el) => el?.getAttribute("data-slot") === "save-status" && /Saved/.test(el.textContent ?? ""), {}, { timeout: 3000 });
      const patch = api.requests.find(({ method }) => method === "PATCH");
      expect((patch?.body as { source_draft_version?: number }).source_draft_version).toBeUndefined();
      const held = await clientFor(token).getDraft(`story:${story.id}`);
      expect(held.status).toBe("ok");
      if (held.status === "ok") expect(held.data.payload.title).toBe("Held draft");
   });

   it("save first, then load the saved story: the held draft is deleted and never offered again", async () => {
      const story = await seed();
      await putDraft(`story:${story.id}`, draftPayload(story.version, "Held draft"));
      await clientFor(token).updateStory(story.id, { version: story.version, title: "Saved elsewhere" });
      const { unmount } = render(<StoryEditor apiUrl={API} storyId={story.id} getAccessToken={async () => token} fetch={api.fetch} />);
      await screen.findByText(/this story was saved elsewhere after the draft was written/);

      fireEvent.change(screen.getByLabelText(/^Title/), { target: { value: "Typed over the saved record" } });
      fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
      await screen.findByText((_, el) => el?.getAttribute("data-slot") === "save-status" && /Saved/.test(el.textContent ?? ""), {}, { timeout: 3000 });

      fireEvent.click(screen.getByRole("button", { name: "Load the saved story" }));
      await advance(1);
      expect((await clientFor(token).getDraft(`story:${story.id}`)).status).toBe("notFound");

      unmount();
      render(<StoryEditor apiUrl={API} storyId={story.id} getAccessToken={async () => token} fetch={api.fetch} />);
      expect(await screen.findByLabelText(/^Title/)).toHaveValue("Typed over the saved record");
      expect(screen.queryByText(/this story was saved elsewhere after the draft was written/)).not.toBeInTheDocument();
   });

   it("save first, then keep the draft: the held text writes forward without a false conflict", async () => {
      const story = await seed();
      await putDraft(`story:${story.id}`, draftPayload(story.version, "Held draft"));
      await clientFor(token).updateStory(story.id, { version: story.version, title: "Saved elsewhere" });
      render(<StoryEditor apiUrl={API} storyId={story.id} getAccessToken={async () => token} fetch={api.fetch} />);
      await screen.findByText(/this story was saved elsewhere after the draft was written/);

      fireEvent.change(screen.getByLabelText(/^Title/), { target: { value: "Typed over the saved record" } });
      fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
      await screen.findByText((_, el) => el?.getAttribute("data-slot") === "save-status" && /Saved/.test(el.textContent ?? ""), {}, { timeout: 3000 });

      api.requests.length = 0;
      fireEvent.click(screen.getByRole("button", { name: "Keep the draft" }));
      expect(await screen.findByLabelText(/^Title/)).toHaveValue("Held draft");
      await advance(1700);
      // The held text writes forward at the draft's real version: accepted, never a phantom two-tab conflict.
      expect(screen.queryByText(/being written somewhere else/)).not.toBeInTheDocument();
      expect(draftPuts().length).toBeGreaterThan(0);
      const written = await clientFor(token).getDraft(`story:${story.id}`);
      expect(written.status).toBe("ok");
      if (written.status === "ok") expect(written.data.payload.title).toBe("Held draft");
   });

   it("the restored notice clears after the save that consumes the draft", async () => {
      const story = await seed();
      await putDraft(`story:${story.id}`, draftPayload(story.version, "Restored title"));
      render(<StoryEditor apiUrl={API} storyId={story.id} getAccessToken={async () => token} fetch={api.fetch} />);
      await screen.findByText("An unsaved draft was restored.");

      fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
      await screen.findByText((_, el) => el?.getAttribute("data-slot") === "save-status" && /Saved/.test(el.textContent ?? ""), {}, { timeout: 3000 });
      expect(screen.queryByText("An unsaved draft was restored.")).not.toBeInTheDocument();
   });

   it("a draft whose base_version the story moved past produces the choice, discarding nothing silently", async () => {
      const story = await seed();
      const draft = await putDraft(`story:${story.id}`, draftPayload(story.version, "Draft title"));
      // Another sitting saves over the draft's base.
      const moved = await clientFor(token).updateStory(story.id, { version: story.version, title: "Saved elsewhere" });
      expect(moved.status).toBe("ok");

      render(<StoryEditor apiUrl={API} storyId={story.id} getAccessToken={async () => token} fetch={api.fetch} />);
      // Nothing is discarded or applied: the form shows the saved record and the choice is shown.
      expect(await screen.findByLabelText(/^Title/)).toHaveValue("Saved elsewhere");
      expect(await screen.findByText(/this story was saved elsewhere after the draft was written/)).toBeInTheDocument();

      // Keep the draft: the draft text enters the form and the record is not overwritten.
      fireEvent.click(screen.getByRole("button", { name: "Keep the draft" }));
      expect(await screen.findByLabelText(/^Title/)).toHaveValue("Draft title");
      const stillThere = await clientFor(token).getDraft(`story:${story.id}`);
      expect(stillThere.status).toBe("ok");
      void draft;
   });

   it("load the saved story drops the draft text and deletes the draft", async () => {
      const story = await seed();
      await putDraft(`story:${story.id}`, draftPayload(story.version, "Draft title"));
      await clientFor(token).updateStory(story.id, { version: story.version, title: "Saved elsewhere" });

      render(<StoryEditor apiUrl={API} storyId={story.id} getAccessToken={async () => token} fetch={api.fetch} />);
      await screen.findByText(/this story was saved elsewhere after the draft was written/);
      fireEvent.click(screen.getByRole("button", { name: "Load the saved story" }));
      await advance(1);
      expect(screen.getByLabelText(/^Title/)).toHaveValue("Saved elsewhere");
      const remaining = await clientFor(token).getDraft(`story:${story.id}`);
      expect(remaining.status).toBe("notFound");
   });

   it("two tabs writing the same draft produce the conflict choice, never a silent overwrite", async () => {
      const story = await seed();
      render(<StoryEditor apiUrl={API} storyId={story.id} getAccessToken={async () => token} fetch={api.fetch} />);
      await screen.findByRole("button", { name: "Save changes" });
      await advance(100);

      fireEvent.change(screen.getByLabelText(/^Title/), { target: { value: "Tab one" } });
      await advance(1600);
      expect(draftPuts().length).toBe(1);

      // The other tab writes the same key: the next write here conflicts.
      const other = await clientFor(token).getDraft(`story:${story.id}`);
      if (other.status !== "ok") throw new Error("no draft");
      const overwritten = await clientFor(token).putDraft(`story:${story.id}`, {
         schema_version: "in.prep-draft/1",
         payload: draftPayload(story.version, "Tab two"),
         version: other.data.version,
      });
      expect(overwritten.status).toBe("ok");

      fireEvent.change(screen.getByLabelText(/^Title/), { target: { value: "Tab one more" } });
      await advance(1600);
      expect(await screen.findByText(/being written somewhere else/)).toBeInTheDocument();

      // Load the other draft: this form's text is replaced with the other tab's, by choice.
      fireEvent.click(screen.getByRole("button", { name: "Load the other draft" }));
      expect(await screen.findByLabelText(/^Title/)).toHaveValue("Tab two");
   });

   it("keyboard-only: the restore notice and discard are native buttons reached by focus", async () => {
      const story = await seed();
      await putDraft(`story:${story.id}`, draftPayload(story.version, "Draft title"));
      render(<StoryEditor apiUrl={API} storyId={story.id} getAccessToken={async () => token} fetch={api.fetch} />);
      await screen.findByText("An unsaved draft was restored.");
      // Every control of restore and discard is a native type=button control, so Enter/Space activation comes
      // with the browser; none is focus-removed. The browser keyboard path itself is covered in the e2e pass.
      const discard = screen.getByRole("button", { name: "Discard draft" });
      expect(discard.tagName).toBe("BUTTON");
      expect(discard).not.toHaveAttribute("tabindex", "-1");
      discard.focus();
      expect(document.activeElement).toBe(discard);
      fireEvent.click(discard);
      expect(await screen.findByLabelText(/^Title/)).toHaveValue("Migration");
   });
});

describe("the new-story draft", () => {
   it("restores the unsubmitted form after a reload", async () => {
      await putDraft("story:new", draftPayload(null, "Unsubmitted title"));
      render(<NewStory apiUrl={API} getAccessToken={async () => token} fetch={api.fetch} />);
      await screen.findByText("An unsaved draft was restored.");
      expect(screen.getByLabelText(/^Title/)).toHaveValue("Unsubmitted title");
      expect(screen.getByText("An unsaved draft was restored.")).toBeInTheDocument();
   });

   it("a successful create consumes the draft", async () => {
      render(<NewStory apiUrl={API} getAccessToken={async () => token} fetch={api.fetch} />);
      await screen.findByRole("button", { name: "Create story" });
      await advance(100);

      fireEvent.change(screen.getByLabelText(/^Title/), { target: { value: "Fresh story" } });
      await advance(1600);
      expect(draftPuts().length).toBeGreaterThan(0);

      fireEvent.click(screen.getByRole("button", { name: "Create story" }));
      await advance(1);
      const create = api.requests.find(({ method, path }) => method === "POST" && path === "/stories");
      expect((create?.body as { source_draft_version?: number }).source_draft_version).toBeGreaterThan(0);
      const remaining = await clientFor(token).getDraft("story:new");
      expect(remaining.status).toBe("notFound");
      void draftGets;
   });
});
