import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
const session = vi.hoisted(() => ({ signedIn: true }));
vi.mock("@/lib/supabase/client", () => ({
   createClient: () => ({ auth: { getSession: () => Promise.resolve({ data: { session: session.signedIn ? { user: { id: "tester" } } : null }, error: null }) } }),
}));
import { fixturePreparationRepository } from "@/lib/preparation/fixture";
import { newMistakeDraftPayload } from "@/lib/preparation/mistake-drafts";
import { PreparationReadError } from "@/lib/preparation/real-client";
import type { PreparationRepository } from "@/lib/preparation/repository";
import type { MistakePatchInput } from "@/lib/preparation/types";
import { MistakeNotebook } from "./MistakeNotebook";

vi.mock("next/link", async () => {
   const { createElement } = await import("react");
   return {
      useLinkStatus: () => ({ pending: false }),
      default: ({ prefetch, ...props }: { href: string; prefetch?: boolean; children: React.ReactNode }) => createElement("a", { "data-prefetch": String(prefetch), ...props }),
   };
});

async function expandMistake(title: string) {
   const stop = await screen.findByRole("button", { name: new RegExp(title.replaceAll(" ", "\\s+")) });
   fireEvent.click(stop);
   return stop;
}

describe("the mistakes trail", () => {
   it("shows active mistakes as expandable trail stops and resolved mistakes under Put away", async () => {
      render(<MistakeNotebook repository={fixturePreparationRepository()} />);
      expect(await screen.findByRole("heading", { name: "Mistakes" })).toBeInTheDocument();
      expect(await screen.findByRole("button", { name: /Synthetic fixture mistake: cache invalidation/ })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /Synthetic fixture mistake: backpressure/ })).toBeInTheDocument();
      expect(await screen.findByRole("heading", { name: "Put away" })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /Synthetic fixture mistake: index choice/ })).toBeInTheDocument();
      expect(screen.queryByText(/mastery|score|rank|strength/i)).toBeNull();
   });

   it("shows the approved empty state and practice route when there are no mistakes", async () => {
      render(<MistakeNotebook repository={fixturePreparationRepository("new")} />);
      expect(await screen.findByRole("heading", { name: "No mistakes noted" })).toBeInTheDocument();
      expect(screen.getByText(/After an attempt, note one thing to fix/)).toBeInTheDocument();
      expect(screen.getByRole("link", { name: "Start practice" })).toHaveAttribute("href", "/practice");
   });

   it("records a manual mistake for tomorrow with free-text and suggested topics", async () => {
      render(<MistakeNotebook repository={fixturePreparationRepository("new")} />);
      fireEvent.click(await screen.findByRole("button", { name: "Record a mistake" }));
      expect(screen.getByLabelText(/What went wrong/)).toHaveFocus();
      fireEvent.change(screen.getByLabelText(/What went wrong/), { target: { value: "Synthetic note: forgot invalidation" } });
      fireEvent.click(screen.getByRole("button", { name: /Sizing/ }));
      fireEvent.change(screen.getByLabelText(/^Topics/), { target: { value: "sizing, capacity planning" } });
      fireEvent.change(screen.getByLabelText(/Next time I will/), { target: { value: "Synthetic detail." } });
      fireEvent.click(screen.getByRole("button", { name: "Save mistake" }));
      expect(await screen.findByRole("button", { name: /Synthetic note: forgot invalidation/ })).toBeInTheDocument();
      expect(screen.queryByRole("heading", { name: "No mistakes noted" })).toBeNull();
   });

   it("records a kept mistake without a revisit under Put away", async () => {
      render(<MistakeNotebook repository={fixturePreparationRepository("new")} />);
      fireEvent.click(await screen.findByRole("button", { name: "Record a mistake" }));
      fireEvent.change(screen.getByLabelText(/What went wrong/), { target: { value: "Synthetic note: keep only" } });
      fireEvent.click(screen.getByRole("button", { name: /Just keep it/ }));
      fireEvent.click(screen.getByRole("button", { name: "Save mistake" }));
      expect(await screen.findByRole("heading", { name: "Put away" })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /Synthetic note: keep only/ })).toBeInTheDocument();
   });

   it("restores the shared new-mistake draft in the manual composer", async () => {
      const repository = fixturePreparationRepository("new");
      await repository.putDraft("mistake:new", {
         schema_version: "in.prep-mistake-draft/1",
         payload: newMistakeDraftPayload({ title: "Manual draft title", detail: "Manual draft detail.", topic_keys: ["requirements"], status: "resolved", resource: null, source_kind: "manual" }),
         version: 0,
      });
      render(<MistakeNotebook repository={repository} />);
      fireEvent.click(await screen.findByRole("button", { name: "Record a mistake" }));
      await waitFor(() => expect((screen.getByLabelText(/What went wrong/) as HTMLInputElement).value).toBe("Manual draft title"));
      expect((screen.getByLabelText(/Next time I will/) as HTMLTextAreaElement).value).toBe("Manual draft detail.");
      expect((screen.getByLabelText(/^Topics/) as HTMLInputElement).value).toBe("requirements");
      expect(screen.getByRole("button", { name: /Just keep it/ })).toHaveAttribute("aria-pressed", "true");
   });

   it("flushes the manual draft into the final mistake write", async () => {
      const repository = fixturePreparationRepository("new");
      const creates: Parameters<PreparationRepository["createMistake"]>[0][] = [];
      const realCreate = repository.createMistake.bind(repository);
      repository.createMistake = async (input, options) => {
         creates.push(input);
         return realCreate(input, options);
      };
      render(<MistakeNotebook repository={repository} />);
      fireEvent.click(await screen.findByRole("button", { name: "Record a mistake" }));
      fireEvent.change(screen.getByLabelText(/What went wrong/), { target: { value: "Manual draft final save" } });
      fireEvent.click(screen.getByRole("button", { name: "Save mistake" }));
      expect(await screen.findByRole("button", { name: /Manual draft final save/ })).toBeInTheDocument();
      expect(creates).toHaveLength(1);
      expect(creates[0].source_draft_version).toBeTypeOf("number");
      expect((await repository.readDraft("mistake:new").catch(() => null))).toBeNull();
   });

   it("writes a pending manual draft when the notebook unmounts inside the autosave delay", async () => {
      const repository = fixturePreparationRepository("new");
      const puts: Parameters<PreparationRepository["putDraft"]>[1][] = [];
      const realPutDraft = repository.putDraft.bind(repository);
      repository.putDraft = async (key, input) => {
         puts.push(input);
         return realPutDraft(key, input);
      };
      const view = render(<MistakeNotebook repository={repository} />);
      fireEvent.click(await screen.findByRole("button", { name: "Record a mistake" }));
      fireEvent.change(screen.getByLabelText(/What went wrong/), { target: { value: "Manual words typed before leaving" } });
      view.unmount();
      await waitFor(() => expect(puts).toHaveLength(1));
      expect(puts[0].payload).toMatchObject({ title: "Manual words typed before leaving", source_kind: "manual" });
   });

   it("keeps typed text and saves a manual mistake when the pre-051 server refuses the draft", async () => {
      const repository = fixturePreparationRepository("new");
      let draftWrites = 0;
      repository.putDraft = async () => {
         draftWrites += 1;
         throw new PreparationReadError("write failed: 422", { code: "validation_error", status: 422 });
      };
      const creates: Parameters<PreparationRepository["createMistake"]>[0][] = [];
      const realCreate = repository.createMistake.bind(repository);
      repository.createMistake = async (input, options) => {
         creates.push(input);
         return realCreate(input, options);
      };
      render(<MistakeNotebook repository={repository} />);
      fireEvent.click(await screen.findByRole("button", { name: "Record a mistake" }));
      fireEvent.change(screen.getByLabelText(/What went wrong/), { target: { value: "Typed without draft support" } });
      fireEvent.change(screen.getByLabelText(/Next time I will/), { target: { value: "Words that must stay." } });
      await waitFor(() => expect(draftWrites).toBeGreaterThan(0), { timeout: 2000 });
      expect((screen.getByLabelText(/What went wrong/) as HTMLInputElement).value).toBe("Typed without draft support");
      expect((screen.getByLabelText(/Next time I will/) as HTMLTextAreaElement).value).toBe("Words that must stay.");
      fireEvent.click(screen.getByRole("button", { name: "Save mistake" }));
      expect(await screen.findByRole("button", { name: /Typed without draft support/ })).toBeInTheDocument();
      expect(creates).toHaveLength(1);
      expect("source_draft_version" in creates[0]).toBe(false);
   });

   it("does not restore a manual create draft over words typed while it is loading", async () => {
      const repository = fixturePreparationRepository();
      await repository.putDraft("mistake:new", {
         schema_version: "in.prep-mistake-draft/1",
         payload: newMistakeDraftPayload({ base_version: null, title: "Recovered manual title", detail: "", topic_keys: [], status: "active", resource: null, source_kind: "manual" }),
         version: 0,
      });
      const realReadDraft = repository.readDraft.bind(repository);
      let releaseRead!: () => void;
      const readGate = new Promise<void>((resolve) => {
         releaseRead = resolve;
      });
      repository.readDraft = async (key) => {
         const row = await realReadDraft(key);
         await readGate;
         return row;
      };
      const puts: Parameters<PreparationRepository["putDraft"]>[1][] = [];
      const realPutDraft = repository.putDraft.bind(repository);
      repository.putDraft = async (key, input) => {
         puts.push(input);
         return realPutDraft(key, input);
      };
      render(<MistakeNotebook repository={repository} />);
      fireEvent.click(await screen.findByRole("button", { name: "Record a mistake" }));
      fireEvent.change(screen.getByLabelText(/What went wrong/), { target: { value: "Manual words typed first" } });
      releaseRead();
      expect(await screen.findByText(/not restored over the words already typed/)).toBeInTheDocument();
      expect((screen.getByLabelText(/What went wrong/) as HTMLInputElement).value).toBe("Manual words typed first");
      expect(await screen.findByText(/The draft changed somewhere else/)).toBeInTheDocument();
      await new Promise((resolve) => setTimeout(resolve, 750));
      expect(puts).toHaveLength(0);
      fireEvent.click(screen.getByRole("button", { name: "Save my words as the draft" }));
      await waitFor(() => expect(puts).toHaveLength(1));
      expect(puts[0].payload).toMatchObject({ title: "Manual words typed first" });
   });

   it("autosaves words typed while an empty manual draft is loading", async () => {
      const repository = fixturePreparationRepository();
      await repository.putDraft("mistake:new", {
         schema_version: "in.prep-mistake-draft/1",
         payload: { base_version: null, status: "active", resource: { kind: "practice_attempt", id: "attempt-earlier", schema_version: "in.prep-resource/1" }, source_kind: "practice_attempt" },
         version: 0,
      });
      const realReadDraft = repository.readDraft.bind(repository);
      let releaseRead!: () => void;
      const readGate = new Promise<void>((resolve) => {
         releaseRead = resolve;
      });
      repository.readDraft = async (key) => {
         const row = await realReadDraft(key);
         await readGate;
         return row;
      };
      const puts: Parameters<PreparationRepository["putDraft"]>[1][] = [];
      const realPutDraft = repository.putDraft.bind(repository);
      repository.putDraft = async (key, input) => {
         puts.push(input);
         return realPutDraft(key, input);
      };
      render(<MistakeNotebook repository={repository} />);
      fireEvent.click(await screen.findByRole("button", { name: "Record a mistake" }));
      fireEvent.change(screen.getByLabelText(/What went wrong/), { target: { value: "Typed over an empty draft" } });
      releaseRead();
      await waitFor(() => expect((screen.getByLabelText(/What went wrong/) as HTMLInputElement).value).toBe("Typed over an empty draft"));
      expect(screen.queryByText(/not restored over the words already typed/)).not.toBeInTheDocument();
      expect(screen.queryByText(/The draft changed somewhere else/)).not.toBeInTheDocument();
      await waitFor(() => expect(puts).toHaveLength(1), { timeout: 2000 });
      expect(puts[0].payload).toMatchObject({ title: "Typed over an empty draft", resource: null, source_kind: "manual" });
   });

   it("keeps a recovered create draft's original resource context in the manual composer", async () => {
      const repository = fixturePreparationRepository("new");
      const resource = { kind: "practice_attempt" as const, id: "attempt-synthetic", schema_version: "in.prep-resource/1" as const };
      await repository.putDraft("mistake:new", {
         schema_version: "in.prep-mistake-draft/1",
         payload: newMistakeDraftPayload({ title: "Attempt draft title", detail: "", topic_keys: [], status: "active", resource, source_kind: "practice_attempt" }),
         version: 0,
      });
      const creates: Parameters<PreparationRepository["createMistake"]>[0][] = [];
      const realCreate = repository.createMistake.bind(repository);
      repository.createMistake = async (input, options) => {
         creates.push(input);
         return realCreate(input, options);
      };
      render(<MistakeNotebook repository={repository} />);
      fireEvent.click(await screen.findByRole("button", { name: "Record a mistake" }));
      await waitFor(() => expect((screen.getByLabelText(/What went wrong/) as HTMLInputElement).value).toBe("Attempt draft title"));
      expect(await screen.findByText(/Restored from an earlier note/)).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Save mistake" }));
      expect(await screen.findByRole("button", { name: /Attempt draft title/ })).toBeInTheDocument();
      expect(creates).toHaveLength(1);
      expect(creates[0].resource).toEqual(resource);
      expect(creates[0].source_kind).toBe("practice_attempt");
   });

   it("starts a restored linked draft fresh in the manual composer", async () => {
      const repository = fixturePreparationRepository("new");
      const resource = { kind: "practice_attempt" as const, id: "attempt-synthetic", schema_version: "in.prep-resource/1" as const };
      await repository.putDraft("mistake:new", {
         schema_version: "in.prep-mistake-draft/1",
         payload: newMistakeDraftPayload({ title: "Attempt draft title", detail: "Attempt detail.", topic_keys: ["sizing"], status: "active", resource, source_kind: "practice_attempt" }),
         version: 0,
      });
      const creates: Parameters<PreparationRepository["createMistake"]>[0][] = [];
      const realCreate = repository.createMistake.bind(repository);
      repository.createMistake = async (input, options) => {
         creates.push(input);
         return realCreate(input, options);
      };
      render(<MistakeNotebook repository={repository} />);
      fireEvent.click(await screen.findByRole("button", { name: "Record a mistake" }));
      await waitFor(() => expect((screen.getByLabelText(/What went wrong/) as HTMLInputElement).value).toBe("Attempt draft title"));
      fireEvent.click(screen.getByRole("button", { name: "Start fresh" }));
      await waitFor(() => expect((screen.getByLabelText(/What went wrong/) as HTMLInputElement).value).toBe(""));
      expect(screen.queryByText(/Restored from an earlier note/)).not.toBeInTheDocument();
      fireEvent.change(screen.getByLabelText(/What went wrong/), { target: { value: "Fresh manual title" } });
      fireEvent.click(screen.getByRole("button", { name: "Save mistake" }));
      expect(await screen.findByRole("button", { name: /Fresh manual title/ })).toBeInTheDocument();
      expect(creates).toHaveLength(1);
      expect(creates[0].resource).toBeNull();
      expect(creates[0].source_kind).toBe("manual");
   });

   it("ignores the old link on an empty shared draft in the manual composer", async () => {
      const repository = fixturePreparationRepository("new");
      await repository.putDraft("mistake:new", {
         schema_version: "in.prep-mistake-draft/1",
         payload: newMistakeDraftPayload({ title: "", detail: "", topic_keys: [], status: "active", resource: { kind: "practice_attempt", id: "attempt-earlier", schema_version: "in.prep-resource/1" }, source_kind: "practice_attempt" }),
         version: 0,
      });
      const creates: Parameters<PreparationRepository["createMistake"]>[0][] = [];
      const realCreate = repository.createMistake.bind(repository);
      repository.createMistake = async (input, options) => {
         creates.push(input);
         return realCreate(input, options);
      };
      const readKeys: string[] = [];
      const realRead = repository.readDraft.bind(repository);
      repository.readDraft = async (key) => {
         readKeys.push(key);
         return realRead(key);
      };
      render(<MistakeNotebook repository={repository} />);
      fireEvent.click(await screen.findByRole("button", { name: "Record a mistake" }));
      await waitFor(() => expect(readKeys).toContain("mistake:new"));
      fireEvent.change(screen.getByLabelText(/What went wrong/), { target: { value: "Manual note after empty draft" } });
      fireEvent.click(screen.getByRole("button", { name: "Save mistake" }));
      expect(await screen.findByRole("button", { name: /Manual note after empty draft/ })).toBeInTheDocument();
      expect(creates).toHaveLength(1);
      expect(creates[0].resource).toBeNull();
      expect(creates[0].source_kind).toBe("manual");
   });

   it("keeps an unseen manual draft when a different mistake is saved", async () => {
      const repository = fixturePreparationRepository("new");
      await repository.putDraft("mistake:new", {
         schema_version: "in.prep-mistake-draft/1",
         payload: newMistakeDraftPayload({ base_version: null, title: "Unseen manual draft", detail: "Keep these words.", topic_keys: [], status: "active", resource: null, source_kind: "manual" }),
         version: 0,
      });
      const realReadDraft = repository.readDraft.bind(repository);
      let releaseRead!: () => void;
      const readGate = new Promise<void>((resolve) => {
         releaseRead = resolve;
      });
      repository.readDraft = async (key) => {
         const row = await realReadDraft(key);
         await readGate;
         return row;
      };
      const creates: Parameters<PreparationRepository["createMistake"]>[0][] = [];
      const realCreate = repository.createMistake.bind(repository);
      repository.createMistake = async (input, options) => {
         creates.push(input);
         return realCreate(input, options);
      };
      render(<MistakeNotebook repository={repository} />);
      fireEvent.click(await screen.findByRole("button", { name: "Record a mistake" }));
      fireEvent.change(screen.getByLabelText(/What went wrong/), { target: { value: "Different manual note" } });
      releaseRead();
      expect(await screen.findByText(/The draft changed somewhere else/)).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Save mistake" }));
      expect(await screen.findByRole("button", { name: /Different manual note/ })).toBeInTheDocument();
      expect(creates).toHaveLength(1);
      expect("source_draft_version" in creates[0]).toBe(false);
      const retained = await repository.readDraft("mistake:new");
      expect(retained.payload).toMatchObject({ title: "Unseen manual draft", detail: "Keep these words." });
   });

   it("reloads the manual draft when the composer is closed during its first read", async () => {
      const repository = fixturePreparationRepository("new");
      await repository.putDraft("mistake:new", {
         schema_version: "in.prep-mistake-draft/1",
         payload: newMistakeDraftPayload({ title: "Draft read after reopening", detail: "", topic_keys: [], status: "active", resource: null, source_kind: "manual" }),
         version: 0,
      });
      const realReadDraft = repository.readDraft.bind(repository);
      let reads = 0;
      let releaseRead!: () => void;
      const readGate = new Promise<void>((resolve) => {
         releaseRead = resolve;
      });
      repository.readDraft = async (key) => {
         reads += 1;
         const row = await realReadDraft(key);
         if (reads === 1) await readGate;
         return row;
      };
      render(<MistakeNotebook repository={repository} />);
      fireEvent.click(await screen.findByRole("button", { name: "Record a mistake" }));
      fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
      releaseRead();
      fireEvent.click(await screen.findByRole("button", { name: "Record a mistake" }));
      await waitFor(() => expect((screen.getByLabelText(/What went wrong/) as HTMLInputElement).value).toBe("Draft read after reopening"));
      expect(reads).toBeGreaterThanOrEqual(2);
   });

   it("reuses one write key when a retained mistake draft is reopened after an uncertain failure", async () => {
      const repository = fixturePreparationRepository("new");
      const real = repository.createMistake.bind(repository);
      const keys: (string | undefined)[] = [];
      const bodies: Parameters<PreparationRepository["createMistake"]>[0][] = [];
      let fail = true;
      repository.createMistake = async (input, options) => {
         keys.push(options?.idempotencyKey);
         bodies.push(input);
         if (fail) {
            fail = false;
            throw new Error("synthetic uncertain network failure");
         }
         return real(input, options);
      };
      render(<MistakeNotebook repository={repository} />);
      fireEvent.click(await screen.findByRole("button", { name: "Record a mistake" }));
      fireEvent.change(screen.getByLabelText(/What went wrong/), { target: { value: "Synthetic note: retry key" } });
      fireEvent.click(screen.getByRole("button", { name: "Save mistake" }));
      expect(await screen.findByText(/could not be saved/)).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
      fireEvent.click(screen.getByRole("button", { name: "Record a mistake" }));
      fireEvent.click(screen.getByRole("button", { name: "Save mistake" }));
      expect(await screen.findByRole("button", { name: /Synthetic note: retry key/ })).toBeInTheDocument();
      expect(keys).toHaveLength(2);
      expect(keys[0]).toBe(keys[1]);
      expect(keys[0]).toMatch(/^mc[A-Za-z0-9_-]{14,62}$/);
      expect(bodies).toHaveLength(2);
      expect(bodies[1]).toEqual(bodies[0]);
   });

   it("edits title detail and topics with the row version", async () => {
      const repository = fixturePreparationRepository();
      const real = repository.patchMistake.bind(repository);
      const patches: MistakePatchInput[] = [];
      repository.patchMistake = async (mistakeId, patch) => {
         patches.push(patch);
         return real(mistakeId, patch);
      };
      render(<MistakeNotebook repository={repository} />);
      await expandMistake("Synthetic fixture mistake: cache invalidation");
      fireEvent.click(screen.getByRole("button", { name: "Edit" }));
      fireEvent.change(screen.getByLabelText(/What went wrong/), { target: { value: "Synthetic edited mistake" } });
      fireEvent.change(screen.getByLabelText(/^Topics/), { target: { value: "caching, custom concern" } });
      fireEvent.change(screen.getByLabelText(/Next time I will/), { target: { value: "Use a versioned namespace." } });
      fireEvent.click(screen.getByRole("button", { name: "Save" }));
      await waitFor(() => expect(patches).toHaveLength(1));
      expect(patches[0]).toMatchObject({ title: "Synthetic edited mistake", detail: "Use a versioned namespace.", topic_keys: ["caching", "custom concern"], version: 3 });
      expect(patches[0].source_draft_version).toBeTypeOf("number");
      expect(await screen.findByRole("button", { name: /Synthetic edited mistake/ })).toBeInTheDocument();
      await expect(repository.readDraft("mistake:5f9a0a2e-0000-4000-8000-000000000001")).rejects.toThrow();
   });

   it("stores only changed fields in an edit draft", async () => {
      const repository = fixturePreparationRepository();
      const puts: Parameters<PreparationRepository["putDraft"]>[1][] = [];
      const realPut = repository.putDraft.bind(repository);
      repository.putDraft = async (key, input) => {
         if (key === "mistake:5f9a0a2e-0000-4000-8000-000000000001") puts.push(input);
         return realPut(key, input);
      };
      render(<MistakeNotebook repository={repository} />);
      await expandMistake("Synthetic fixture mistake: cache invalidation");
      fireEvent.click(screen.getByRole("button", { name: "Edit" }));
      fireEvent.change(screen.getByLabelText(/What went wrong/), { target: { value: "Only the title changed" } });
      await waitFor(() => expect(puts.length).toBeGreaterThan(0), { timeout: 2000 });
      expect(puts.at(-1)?.payload.title).toBe("Only the title changed");
      expect(puts.at(-1)?.payload).not.toHaveProperty("detail");
      expect(puts.at(-1)?.payload).not.toHaveProperty("topic_keys");
   });

   it("restores a matching edit draft for the mistake being edited", async () => {
      const repository = fixturePreparationRepository();
      await repository.putDraft("mistake:5f9a0a2e-0000-4000-8000-000000000001", {
         schema_version: "in.prep-mistake-draft/1",
         payload: newMistakeDraftPayload({ base_version: 3, title: "Draft edit title", detail: "Draft next step.", topic_keys: ["failures"], status: "active", resource: null, source_kind: "manual" }),
         version: 0,
      });
      render(<MistakeNotebook repository={repository} />);
      await expandMistake("Synthetic fixture mistake: cache invalidation");
      fireEvent.click(screen.getByRole("button", { name: "Edit" }));
      await waitFor(() => expect((screen.getByLabelText(/What went wrong/) as HTMLInputElement).value).toBe("Draft edit title"));
      expect((screen.getByLabelText(/Next time I will/) as HTMLTextAreaElement).value).toBe("Draft next step.");
      expect((screen.getByLabelText(/^Topics/) as HTMLInputElement).value).toBe("failures");
      const patches: MistakePatchInput[] = [];
      const realPatch = repository.patchMistake.bind(repository);
      repository.patchMistake = async (mistakeId, patch) => {
         patches.push(patch);
         return realPatch(mistakeId, patch);
      };
      fireEvent.click(screen.getByRole("button", { name: "Save" }));
      await waitFor(() => expect(patches).toHaveLength(1));
      expect(patches[0]).toMatchObject({ title: "Draft edit title", detail: "Draft next step.", topic_keys: ["failures"], version: 3 });
   });

   it("does not restore an edit draft over words typed while it is loading", async () => {
      const repository = fixturePreparationRepository();
      await repository.putDraft("mistake:5f9a0a2e-0000-4000-8000-000000000001", {
         schema_version: "in.prep-mistake-draft/1",
         payload: newMistakeDraftPayload({ base_version: 3, title: "Recovered draft title", detail: "Recovered detail.", topic_keys: [], status: "active", resource: null, source_kind: "manual" }),
         version: 0,
      });
      const realReadDraft = repository.readDraft.bind(repository);
      let releaseRead!: () => void;
      const readGate = new Promise<void>((resolve) => {
         releaseRead = resolve;
      });
      repository.readDraft = async (key) => {
         const row = await realReadDraft(key);
         await readGate;
         return row;
      };
      render(<MistakeNotebook repository={repository} />);
      await expandMistake("Synthetic fixture mistake: cache invalidation");
      fireEvent.click(screen.getByRole("button", { name: "Edit" }));
      fireEvent.change(screen.getByLabelText(/What went wrong/), { target: { value: "Typed before recovery" } });
      releaseRead();
      expect(await screen.findByText(/not restored over the words already typed/)).toBeInTheDocument();
      expect((screen.getByLabelText(/What went wrong/) as HTMLInputElement).value).toBe("Typed before recovery");
      expect(await screen.findByText(/The draft changed somewhere else/)).toBeInTheDocument();
   });

   it("autosaves words typed while an empty edit draft is loading", async () => {
      const repository = fixturePreparationRepository();
      await repository.putDraft("mistake:5f9a0a2e-0000-4000-8000-000000000001", {
         schema_version: "in.prep-mistake-draft/1",
         payload: { base_version: 3, status: "active", resource: null, source_kind: "manual" },
         version: 0,
      });
      const realReadDraft = repository.readDraft.bind(repository);
      let releaseRead!: () => void;
      const readGate = new Promise<void>((resolve) => {
         releaseRead = resolve;
      });
      repository.readDraft = async (key) => {
         const row = await realReadDraft(key);
         await readGate;
         return row;
      };
      const puts: Parameters<PreparationRepository["putDraft"]>[1][] = [];
      const realPutDraft = repository.putDraft.bind(repository);
      repository.putDraft = async (key, input) => {
         puts.push(input);
         return realPutDraft(key, input);
      };
      render(<MistakeNotebook repository={repository} />);
      await expandMistake("Synthetic fixture mistake: cache invalidation");
      fireEvent.click(screen.getByRole("button", { name: "Edit" }));
      fireEvent.change(screen.getByLabelText(/What went wrong/), { target: { value: "Typed over an empty edit draft" } });
      releaseRead();
      await waitFor(() => expect((screen.getByLabelText(/What went wrong/) as HTMLInputElement).value).toBe("Typed over an empty edit draft"));
      expect(screen.queryByText(/not restored over the words already typed/)).not.toBeInTheDocument();
      expect(screen.queryByText(/The draft changed somewhere else/)).not.toBeInTheDocument();
      await waitFor(() => expect(puts).toHaveLength(1), { timeout: 2000 });
      expect(puts[0].payload).toMatchObject({ base_version: 3, title: "Typed over an empty edit draft" });
   });

   it("keeps an unseen edit draft when the newer edit is saved", async () => {
      const repository = fixturePreparationRepository();
      await repository.putDraft("mistake:5f9a0a2e-0000-4000-8000-000000000001", {
         schema_version: "in.prep-mistake-draft/1",
         payload: newMistakeDraftPayload({ base_version: 3, title: "Unseen edit draft", detail: "Keep this edit.", topic_keys: [], status: "active", resource: null, source_kind: "manual" }),
         version: 0,
      });
      const realReadDraft = repository.readDraft.bind(repository);
      let releaseRead!: () => void;
      const readGate = new Promise<void>((resolve) => {
         releaseRead = resolve;
      });
      repository.readDraft = async (key) => {
         const row = await realReadDraft(key);
         await readGate;
         return row;
      };
      const patches: MistakePatchInput[] = [];
      const realPatch = repository.patchMistake.bind(repository);
      repository.patchMistake = async (mistakeId, patch) => {
         patches.push(patch);
         return realPatch(mistakeId, patch);
      };
      render(<MistakeNotebook repository={repository} />);
      await expandMistake("Synthetic fixture mistake: cache invalidation");
      fireEvent.click(screen.getByRole("button", { name: "Edit" }));
      fireEvent.change(screen.getByLabelText(/What went wrong/), { target: { value: "Different newer edit" } });
      releaseRead();
      expect(await screen.findByText(/The draft changed somewhere else/)).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Save" }));
      await waitFor(() => expect(patches).toHaveLength(1));
      expect("source_draft_version" in patches[0]).toBe(false);
      const retained = await repository.readDraft("mistake:5f9a0a2e-0000-4000-8000-000000000001");
      expect(retained.payload).toMatchObject({ title: "Unseen edit draft", detail: "Keep this edit." });
   });

   it("does not restore an edit draft whose base version is stale", async () => {
      const repository = fixturePreparationRepository();
      await repository.putDraft("mistake:5f9a0a2e-0000-4000-8000-000000000001", {
         schema_version: "in.prep-mistake-draft/1",
         payload: newMistakeDraftPayload({ base_version: 2, title: "Stale draft title", detail: "Stale detail.", topic_keys: [], status: "active", resource: null, source_kind: "manual" }),
         version: 0,
      });
      render(<MistakeNotebook repository={repository} />);
      await expandMistake("Synthetic fixture mistake: cache invalidation");
      fireEvent.click(screen.getByRole("button", { name: "Edit" }));
      expect(await screen.findByText(/older version is still saved/)).toBeInTheDocument();
      expect((screen.getByLabelText(/What went wrong/) as HTMLInputElement).value).toBe("Synthetic fixture mistake: cache invalidation");
   });

   it("writes a pending edit draft when the notebook unmounts inside the autosave delay", async () => {
      const repository = fixturePreparationRepository();
      const puts: Parameters<PreparationRepository["putDraft"]>[1][] = [];
      const realPutDraft = repository.putDraft.bind(repository);
      repository.putDraft = async (key, input) => {
         puts.push(input);
         return realPutDraft(key, input);
      };
      const view = render(<MistakeNotebook repository={repository} />);
      await expandMistake("Synthetic fixture mistake: cache invalidation");
      fireEvent.click(screen.getByRole("button", { name: "Edit" }));
      fireEvent.change(screen.getByLabelText(/What went wrong/), { target: { value: "Edited words typed before leaving" } });
      view.unmount();
      await waitFor(() => expect(puts).toHaveLength(1));
      expect(puts[0].payload).toMatchObject({ base_version: 3, title: "Edited words typed before leaving" });
      expect(puts[0].payload).not.toHaveProperty("detail");
   });

   it("keeps edited text and saves the mistake when the pre-051 server refuses the draft", async () => {
      const repository = fixturePreparationRepository();
      repository.putDraft = async () => {
         throw new PreparationReadError("write failed: 422", { code: "validation_error", status: 422 });
      };
      const patches: MistakePatchInput[] = [];
      const realPatch = repository.patchMistake.bind(repository);
      repository.patchMistake = async (mistakeId, patch) => {
         patches.push(patch);
         return realPatch(mistakeId, patch);
      };
      render(<MistakeNotebook repository={repository} />);
      await expandMistake("Synthetic fixture mistake: cache invalidation");
      fireEvent.click(screen.getByRole("button", { name: "Edit" }));
      const title = screen.getByLabelText(/What went wrong/) as HTMLInputElement;
      fireEvent.change(title, { target: { value: "Edited without a draft" } });
      fireEvent.click(screen.getByRole("button", { name: "Save" }));
      await waitFor(() => expect(patches).toHaveLength(1));
      expect("source_draft_version" in patches[0]).toBe(false);
      expect(patches[0]).toMatchObject({ title: "Edited without a draft", version: 3 });
      expect(title.value).toBe("Edited without a draft");
   });

   it("keeps edited text through a draft conflict and saves after re-reading", async () => {
      const repository = fixturePreparationRepository();
      render(<MistakeNotebook repository={repository} />);
      await expandMistake("Synthetic fixture mistake: cache invalidation");
      fireEvent.click(screen.getByRole("button", { name: "Edit" }));
      fireEvent.change(screen.getByLabelText(/What went wrong/), { target: { value: "First draft words" } });
      const key = "mistake:5f9a0a2e-0000-4000-8000-000000000001";
      let first;
      await waitFor(async () => {
         first = await repository.readDraft(key).catch(() => null);
         expect(first).not.toBeNull();
      }, { timeout: 2000 });
      await repository.putDraft(key, {
         schema_version: "in.prep-mistake-draft/1",
         payload: newMistakeDraftPayload({ base_version: 3, title: "Changed elsewhere", detail: "", topic_keys: [], status: "active", resource: null, source_kind: "manual" }),
         version: first!.version,
      });
      fireEvent.change(screen.getByLabelText(/What went wrong/), { target: { value: "My newer edit" } });
      expect(await screen.findByText(/The draft changed somewhere else/, {}, { timeout: 3000 })).toBeInTheDocument();
      expect((screen.getByLabelText(/What went wrong/) as HTMLInputElement).value).toBe("My newer edit");
      fireEvent.click(screen.getByRole("button", { name: "Save my words as the draft" }));
      await waitFor(() => expect(screen.queryByText(/The draft changed somewhere else/)).toBeNull());
      fireEvent.click(screen.getByRole("button", { name: "Save" }));
      expect(await screen.findByRole("button", { name: /My newer edit/ })).toBeInTheDocument();
      expect((await repository.readDraft(key).catch(() => null))).toBeNull();
   }, 10_000);

   it("retries the current edit values with the reloaded version after a conflict", async () => {
      const repository = fixturePreparationRepository();
      const real = repository.patchMistake.bind(repository);
      const patches: MistakePatchInput[] = [];
      let conflict = true;
      repository.patchMistake = async (mistakeId, patch) => {
         patches.push(patch);
         if (conflict) {
            conflict = false;
            throw new PreparationReadError("version_conflict", { conflict: true, code: "version_conflict" });
         }
         return real(mistakeId, patch);
      };
      render(<MistakeNotebook repository={repository} />);
      await expandMistake("Synthetic fixture mistake: cache invalidation");
      fireEvent.click(screen.getByRole("button", { name: "Edit" }));
      fireEvent.change(screen.getByLabelText(/What went wrong/), { target: { value: "Synthetic conflict edit" } });
      fireEvent.click(screen.getByRole("button", { name: "Save" }));
      expect(await screen.findByText(/Changed on another device/)).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Load latest and save mine" }));
      await waitFor(() => expect(patches).toHaveLength(2));
      expect(patches[1]).toMatchObject({ title: "Synthetic conflict edit", version: 3 });
      expect(await screen.findByRole("button", { name: /Synthetic conflict edit/ })).toBeInTheDocument();
   });

   it("retries only edited fields after a conflict so newer untouched fields survive", async () => {
      const repository = fixturePreparationRepository();
      const mistakeId = "5f9a0a2e-0000-4000-8000-000000000001";
      const realPatch = repository.patchMistake.bind(repository);
      const patches: MistakePatchInput[] = [];
      render(<MistakeNotebook repository={repository} />);
      await expandMistake("Synthetic fixture mistake: cache invalidation");
      fireEvent.click(screen.getByRole("button", { name: "Edit" }));
      await realPatch(mistakeId, { detail: "Changed elsewhere.", topic_keys: ["elsewhere"], version: 3 });
      let conflict = true;
      repository.patchMistake = async (id, patch) => {
         patches.push(patch);
         if (conflict) {
            conflict = false;
            throw new PreparationReadError("version_conflict", { conflict: true, code: "version_conflict" });
         }
         return realPatch(id, patch);
      };
      fireEvent.change(screen.getByLabelText(/What went wrong/), { target: { value: "Synthetic conflict edit" } });
      fireEvent.click(screen.getByRole("button", { name: "Save" }));
      expect(await screen.findByText(/Changed on another device/)).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Load latest and save mine" }));
      await waitFor(() => expect(patches).toHaveLength(2));
      expect(patches[1]).toMatchObject({ title: "Synthetic conflict edit", version: 4 });
      expect(patches[1]).not.toHaveProperty("detail");
      expect(patches[1]).not.toHaveProperty("topic_keys");
      expect((await repository.readMistake(mistakeId)).detail).toBe("Changed elsewhere.");
      expect((await repository.readMistake(mistakeId)).topic_keys).toEqual(["elsewhere"]);
   });

   it("keeps a conflict retry editable when the current title is invalid", async () => {
      const repository = fixturePreparationRepository();
      const realPatch = repository.patchMistake.bind(repository);
      const patches: MistakePatchInput[] = [];
      let conflict = true;
      repository.patchMistake = async (id, patch) => {
         patches.push(patch);
         if (conflict) {
            conflict = false;
            throw new PreparationReadError("version_conflict", { conflict: true, code: "version_conflict" });
         }
         return realPatch(id, patch);
      };
      render(<MistakeNotebook repository={repository} />);
      await expandMistake("Synthetic fixture mistake: cache invalidation");
      fireEvent.click(screen.getByRole("button", { name: "Edit" }));
      fireEvent.change(screen.getByLabelText(/What went wrong/), { target: { value: "Synthetic invalid retry" } });
      fireEvent.click(screen.getByRole("button", { name: "Save" }));
      expect(await screen.findByText(/Changed on another device/)).toBeInTheDocument();
      fireEvent.change(screen.getByLabelText(/What went wrong/), { target: { value: "" } });
      fireEvent.click(screen.getByRole("button", { name: "Load latest and save mine" }));
      expect(await screen.findByText("Give the mistake a short title.")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Save" })).toHaveAttribute("aria-disabled", "false");
      fireEvent.change(screen.getByLabelText(/What went wrong/), { target: { value: "Synthetic corrected retry" } });
      fireEvent.click(screen.getByRole("button", { name: "Load latest and save mine" }));
      await waitFor(() => expect(patches).toHaveLength(2));
      expect(patches[1]).toMatchObject({ title: "Synthetic corrected retry", version: 3 });
      expect(patches[1]).not.toHaveProperty("detail");
      expect(patches[1]).not.toHaveProperty("topic_keys");
   });

   it("does not save a conflict retry after the edit form is cancelled", async () => {
      const repository = fixturePreparationRepository();
      const realPatch = repository.patchMistake.bind(repository);
      const realRead = repository.readMistake.bind(repository);
      const patches: MistakePatchInput[] = [];
      let conflict = true;
      repository.patchMistake = async (id, patch) => {
         patches.push(patch);
         if (conflict) {
            conflict = false;
            throw new PreparationReadError("version_conflict", { conflict: true, code: "version_conflict" });
         }
         return realPatch(id, patch);
      };
      let releaseRead!: () => void;
      const readGate = new Promise<void>((resolve) => {
         releaseRead = resolve;
      });
      repository.readMistake = async (mistakeId) => {
         const latest = await realRead(mistakeId);
         await readGate;
         return latest;
      };
      render(<MistakeNotebook repository={repository} />);
      await expandMistake("Synthetic fixture mistake: cache invalidation");
      fireEvent.click(screen.getByRole("button", { name: "Edit" }));
      fireEvent.change(screen.getByLabelText(/What went wrong/), { target: { value: "Synthetic cancelled retry" } });
      fireEvent.click(screen.getByRole("button", { name: "Save" }));
      expect(await screen.findByText(/Changed on another device/)).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Load latest and save mine" }));
      fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
      releaseRead();
      await new Promise((resolve) => window.setTimeout(resolve, 30));
      expect(patches).toHaveLength(1);
   });

   it("keeps an unconfirmed revision retry key when an edit is opened and cancelled", async () => {
      const repository = fixturePreparationRepository();
      const realComplete = repository.completeRevision.bind(repository);
      const keys: (string | undefined)[] = [];
      let fail = true;
      repository.completeRevision = async (mistakeId, input, options) => {
         keys.push(options?.idempotencyKey);
         if (fail) {
            fail = false;
            throw new Error("synthetic uncertain network failure");
         }
         return realComplete(mistakeId, input, options);
      };
      render(<MistakeNotebook repository={repository} />);
      await expandMistake("Synthetic fixture mistake: cache invalidation");
      fireEvent.click(screen.getByRole("button", { name: /Not yet/ }));
      expect(await screen.findByText(/Didn't save/)).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Edit" }));
      fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
      fireEvent.click(screen.getByRole("button", { name: "Try again" }));
      expect(await screen.findByText(/^Saved — back /)).toBeInTheDocument();
      expect(keys).toHaveLength(2);
      expect(keys[0]).toBe(keys[1]);
      expect(keys[0]).toMatch(/^rc[A-Za-z0-9_-]{14,62}$/);
   });

   it("disables edit fields while a mistake save is in flight", async () => {
      const repository = fixturePreparationRepository();
      const realPatch = repository.patchMistake.bind(repository);
      let calls = 0;
      let release!: () => void;
      const gate = new Promise<void>((resolve) => {
         release = resolve;
      });
      repository.patchMistake = async (mistakeId, patch) => {
         calls += 1;
         await gate;
         return realPatch(mistakeId, patch);
      };
      render(<MistakeNotebook repository={repository} />);
      await expandMistake("Synthetic fixture mistake: cache invalidation");
      fireEvent.click(screen.getByRole("button", { name: "Edit" }));
      fireEvent.change(screen.getByLabelText(/What went wrong/), { target: { value: "Synthetic in-flight edit" } });
      fireEvent.click(screen.getByRole("button", { name: "Save" }));
      await waitFor(() => expect(calls).toBe(1));
      expect(screen.getByLabelText(/What went wrong/)).toBeDisabled();
      expect(screen.getByLabelText(/^Topics/)).toBeDisabled();
      expect(screen.getByLabelText(/Next time I will/)).toBeDisabled();
      release();
      await screen.findByRole("button", { name: "Saved" });
      expect(screen.getByLabelText(/What went wrong/)).toBeDisabled();
      expect(await screen.findByRole("button", { name: /Synthetic in-flight edit/ })).toBeInTheDocument();
      expect(calls).toBe(1);
   });

   it("sends only one create when the mistake save control is activated twice", async () => {
      const repository = fixturePreparationRepository("new");
      const realCreate = repository.createMistake.bind(repository);
      let calls = 0;
      let release!: () => void;
      const gate = new Promise<void>((resolve) => {
         release = resolve;
      });
      repository.createMistake = async (input, options) => {
         calls += 1;
         await gate;
         return realCreate(input, options);
      };
      render(<MistakeNotebook repository={repository} />);
      fireEvent.click(await screen.findByRole("button", { name: "Record a mistake" }));
      fireEvent.change(screen.getByLabelText(/What went wrong/), { target: { value: "Synthetic double-submit note" } });
      const save = screen.getByRole("button", { name: "Save mistake" });
      fireEvent.click(save);
      fireEvent.click(save);
      await waitFor(() => expect(calls).toBe(1));
      expect(screen.getByLabelText(/What went wrong/)).toBeDisabled();
      expect(screen.getByRole("button", { name: /Tomorrow/ })).toBeDisabled();
      release();
      expect(await screen.findByRole("button", { name: /Synthetic double-submit note/ })).toBeInTheDocument();
      expect(calls).toBe(1);
   });

   it("refreshes the notebook when a form is cancelled after a delete conflict", async () => {
      const repository = fixturePreparationRepository();
      repository.deleteMistake = async () => {
         throw new PreparationReadError("version_conflict", { conflict: true, code: "version_conflict" });
      };
      const realList = repository.listMistakes.bind(repository);
      let reads = 0;
      repository.listMistakes = async (options) => {
         reads += 1;
         return realList(options);
      };
      render(<MistakeNotebook repository={repository} />);
      await expandMistake("Synthetic fixture mistake: index choice");
      fireEvent.click(screen.getByRole("button", { name: "Edit" }));
      fireEvent.click(screen.getByRole("button", { name: "Delete" }));
      fireEvent.click(screen.getByRole("button", { name: "Delete for good?" }));
      expect(await screen.findByText(/This mistake changed somewhere else/)).toBeInTheDocument();
      reads = 0;
      fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
      await waitFor(() => expect(reads).toBeGreaterThan(0));
   });

   it("requires a second deliberate tap before deleting a mistake", async () => {
      const repository = fixturePreparationRepository();
      const deleted: [string, number][] = [];
      const realDelete = repository.deleteMistake.bind(repository);
      repository.deleteMistake = async (mistakeId, version) => {
         deleted.push([mistakeId, version]);
         return realDelete(mistakeId, version);
      };
      render(<MistakeNotebook repository={repository} />);
      await expandMistake("Synthetic fixture mistake: index choice");
      fireEvent.click(screen.getByRole("button", { name: "Edit" }));
      fireEvent.click(screen.getByRole("button", { name: "Delete" }));
      expect(deleted).toHaveLength(0);
      fireEvent.click(screen.getByRole("button", { name: "Delete for good?" }));
      await waitFor(() => expect(deleted).toEqual([["5f9a0a2e-0000-4000-8000-000000000003", 6]]));
      await waitFor(() => expect(screen.queryByRole("button", { name: /Synthetic fixture mistake: index choice/ })).toBeNull());
   });

   it("brings a resolved mistake back tomorrow", async () => {
      const repository = fixturePreparationRepository();
      const real = repository.patchMistake.bind(repository);
      const patches: MistakePatchInput[] = [];
      repository.patchMistake = async (mistakeId, patch) => {
         patches.push(patch);
         return real(mistakeId, patch);
      };
      render(<MistakeNotebook repository={repository} />);
      await expandMistake("Synthetic fixture mistake: index choice");
      fireEvent.click(screen.getByRole("button", { name: "Bring back tomorrow" }));
      await waitFor(() => expect(patches).toEqual([{ status: "active", version: 6 }]));
      await waitFor(() => expect(screen.getByRole("button", { name: /Synthetic fixture mistake: index choice/ })).toBeInTheDocument());
   });

   it("keeps the successful revision confirmation visible and re-enables the row", async () => {
      render(<MistakeNotebook repository={fixturePreparationRepository()} />);
      const stop = await expandMistake("Synthetic fixture mistake: cache invalidation");
      fireEvent.click(screen.getByRole("button", { name: /Not yet/ }));
      await waitFor(() => expect(screen.getAllByText(/^Saved — back /).some((element) => !element.closest("[hidden]"))).toBe(true));
      expect(stop).toHaveAttribute("aria-expanded", "false");
      fireEvent.click(stop);
      expect(screen.getByRole("button", { name: /Not yet/ })).toHaveAttribute("aria-disabled", "false");
   });

   it("keeps a conflict notice when the re-read drops the answered item", async () => {
      const repository = fixturePreparationRepository();
      let conflicted = false;
      repository.completeRevision = async () => {
         conflicted = true;
         throw new PreparationReadError("version_conflict", { conflict: true, code: "version_conflict" });
      };
      const realList = repository.listMistakes.bind(repository);
      repository.listMistakes = async (options) => {
         const page = await realList(options);
         if (!conflicted || options?.status !== "active") return page;
         const items = page.items.filter((mistake) => mistake.id !== "5f9a0a2e-0000-4000-8000-000000000001");
         return { items, total: items.length };
      };
      render(<MistakeNotebook repository={repository} />);
      await expandMistake("Synthetic fixture mistake: cache invalidation");
      fireEvent.click(screen.getByRole("button", { name: /Not yet/ }));
      expect(await screen.findByText(/Your answer was not saved/)).toBeInTheDocument();
      await waitFor(() => expect(screen.queryByRole("button", { name: /Synthetic fixture mistake: cache invalidation/ })).toBeNull());
      expect(screen.getByText(/Your answer was not saved/)).toBeInTheDocument();
      expect(screen.getByText(/The schedule has been read again/)).toBeInTheDocument();
   });

   it("puts an active mistake away from its open trail stop", async () => {
      const repository = fixturePreparationRepository();
      const real = repository.patchMistake.bind(repository);
      const patches: MistakePatchInput[] = [];
      repository.patchMistake = async (mistakeId, patch) => {
         patches.push(patch);
         return real(mistakeId, patch);
      };
      render(<MistakeNotebook repository={repository} />);
      await expandMistake("Synthetic fixture mistake: cache invalidation");
      fireEvent.click(screen.getByRole("button", { name: "Put away" }));
      await waitFor(() => expect(patches).toEqual([{ status: "resolved", version: 3 }]));
      await waitFor(() => expect(screen.getByRole("heading", { name: "Put away" })).toBeInTheDocument());
   });

   it("keeps section reads independent when one list fails", async () => {
      const repository = fixturePreparationRepository();
      const realList = repository.listMistakes.bind(repository);
      repository.listMistakes = async (options) => {
         if (options?.status === "resolved") throw new Error("synthetic failure");
         return realList(options);
      };
      render(<MistakeNotebook repository={repository} />);
      expect(await screen.findByRole("button", { name: /Synthetic fixture mistake: cache invalidation/ })).toBeInTheDocument();
      expect(await screen.findByText(/Put-away mistakes could not be read/)).toBeInTheDocument();
   });
});

describe("the tab-close warning on the mistake composers", () => {
   function unloadWarning(): boolean {
      const event = new Event("beforeunload", { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
   }

   it("create: a clean composer does not warn, typed words warn until the draft sync lands", async () => {
      const repository = fixturePreparationRepository("new");
      const puts: Parameters<PreparationRepository["putDraft"]>[1][] = [];
      const realPutDraft = repository.putDraft.bind(repository);
      repository.putDraft = async (key, input) => {
         puts.push(input);
         return realPutDraft(key, input);
      };
      render(<MistakeNotebook repository={repository} />);
      fireEvent.click(await screen.findByRole("button", { name: "Record a mistake" }));
      expect(unloadWarning()).toBe(false);
      fireEvent.change(screen.getByLabelText(/What went wrong/), { target: { value: "Words typed for the guard" } });
      expect(unloadWarning()).toBe(true);
      await waitFor(() => expect(puts.length).toBeGreaterThan(0), { timeout: 2500 });
      await waitFor(() => expect(unloadWarning()).toBe(false), { timeout: 2500 });
      fireEvent.change(screen.getByLabelText(/What went wrong/), { target: { value: "Words typed for the guard, edited again" } });
      expect(unloadWarning()).toBe(true);
   });

   it("create: keeps warning while a draft write has failed, and the words stay", async () => {
      const repository = fixturePreparationRepository("new");
      repository.putDraft = async () => {
         throw new Error("synthetic outage");
      };
      render(<MistakeNotebook repository={repository} />);
      fireEvent.click(await screen.findByRole("button", { name: "Record a mistake" }));
      fireEvent.change(screen.getByLabelText(/What went wrong/), { target: { value: "Words kept through the outage" } });
      await new Promise((resolve) => setTimeout(resolve, 900));
      expect(unloadWarning()).toBe(true);
      expect((screen.getByLabelText(/What went wrong/) as HTMLInputElement).value).toBe("Words kept through the outage");
   });

   it("create: warns while the draft is held in the conflict state", async () => {
      const repository = fixturePreparationRepository();
      await repository.putDraft("mistake:new", {
         schema_version: "in.prep-mistake-draft/1",
         payload: newMistakeDraftPayload({ base_version: null, title: "Recovered manual title", detail: "", topic_keys: [], status: "active", resource: null, source_kind: "manual" }),
         version: 0,
      });
      const realReadDraft = repository.readDraft.bind(repository);
      let releaseRead!: () => void;
      const readGate = new Promise<void>((resolve) => {
         releaseRead = resolve;
      });
      repository.readDraft = async (key) => {
         const row = await realReadDraft(key);
         await readGate;
         return row;
      };
      render(<MistakeNotebook repository={repository} />);
      fireEvent.click(await screen.findByRole("button", { name: "Record a mistake" }));
      fireEvent.change(screen.getByLabelText(/What went wrong/), { target: { value: "Manual words typed first" } });
      releaseRead();
      expect(await screen.findByText(/The draft changed somewhere else/)).toBeInTheDocument();
      expect(unloadWarning()).toBe(true);
   });

   it("create: disarms once the mistake itself is saved", async () => {
      const repository = fixturePreparationRepository("new");
      render(<MistakeNotebook repository={repository} />);
      fireEvent.click(await screen.findByRole("button", { name: "Record a mistake" }));
      fireEvent.change(screen.getByLabelText(/What went wrong/), { target: { value: "Saved right away" } });
      expect(unloadWarning()).toBe(true);
      fireEvent.click(screen.getByRole("button", { name: "Save mistake" }));
      expect(await screen.findByRole("button", { name: /Saved right away/ })).toBeInTheDocument();
      expect(unloadWarning()).toBe(false);
   });

   it("edit: undoing back to the synced draft does not disarm while the pre-undo write can still land", async () => {
      const repository = fixturePreparationRepository();
      const realPutDraft = repository.putDraft.bind(repository);
      let writeInFlight = false;
      let releaseWrite!: () => void;
      const gate = new Promise<void>((resolve) => {
         releaseWrite = resolve;
      });
      repository.putDraft = async (key, input) => {
         writeInFlight = true;
         await gate;
         return realPutDraft(key, input);
      };
      render(<MistakeNotebook repository={repository} />);
      await expandMistake("Synthetic fixture mistake: cache invalidation");
      fireEvent.click(screen.getByRole("button", { name: "Edit" }));
      const field = await screen.findByLabelText(/What went wrong/);
      const original = (field as HTMLInputElement).value;
      fireEvent.change(field, { target: { value: `${original}, edited` } });
      await waitFor(() => expect(writeInFlight).toBe(true), { timeout: 2500 });
      await new Promise((resolve) => setTimeout(resolve, 50));
      // Undo to exactly the last acknowledged draft while the pre-undo write is still in flight: the write
      // can still land and save the edited words, so closing must keep warning.
      fireEvent.change(field, { target: { value: original } });
      expect(unloadWarning()).toBe(true);
      releaseWrite();
      // Once the write lands, the server holds the edited words while the form shows the undone ones — still unsaved.
      await waitFor(() => expect(unloadWarning()).toBe(true), { timeout: 2500 });
   });

   it("create: undoing back to the synced draft does not disarm while the pre-undo write can still land", async () => {
      const repository = fixturePreparationRepository("new");
      const realPutDraft = repository.putDraft.bind(repository);
      let writeInFlight = false;
      let releaseWrite!: () => void;
      const gate = new Promise<void>((resolve) => {
         releaseWrite = resolve;
      });
      repository.putDraft = async (key, input) => {
         writeInFlight = true;
         await gate;
         return realPutDraft(key, input);
      };
      render(<MistakeNotebook repository={repository} />);
      fireEvent.click(await screen.findByRole("button", { name: "Record a mistake" }));
      fireEvent.change(screen.getByLabelText(/What went wrong/), { target: { value: "Typed then undone" } });
      await waitFor(() => expect(writeInFlight).toBe(true), { timeout: 2500 });
      await new Promise((resolve) => setTimeout(resolve, 50));
      fireEvent.change(screen.getByLabelText(/What went wrong/), { target: { value: "" } });
      expect(unloadWarning()).toBe(true);
      releaseWrite();
   });

   it("edit: a pristine edit does not warn, an edit warns until the draft sync lands", async () => {
      const repository = fixturePreparationRepository();
      const puts: Parameters<PreparationRepository["putDraft"]>[1][] = [];
      const realPutDraft = repository.putDraft.bind(repository);
      repository.putDraft = async (key, input) => {
         puts.push(input);
         return realPutDraft(key, input);
      };
      render(<MistakeNotebook repository={repository} />);
      await expandMistake("Synthetic fixture mistake: cache invalidation");
      fireEvent.click(screen.getByRole("button", { name: "Edit" }));
      expect(await screen.findByLabelText(/What went wrong/)).toBeInTheDocument();
      expect(unloadWarning()).toBe(false);
      fireEvent.change(screen.getByLabelText(/What went wrong/), { target: { value: "Synthetic fixture mistake: cache invalidation, edited" } });
      expect(unloadWarning()).toBe(true);
      await waitFor(() => expect(puts.length).toBeGreaterThan(0), { timeout: 2500 });
      await waitFor(() => expect(unloadWarning()).toBe(false), { timeout: 2500 });
   });
});
