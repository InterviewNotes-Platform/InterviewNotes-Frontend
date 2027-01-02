import type { ComponentProps } from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { fixturePreparationRepository } from "@/lib/preparation/fixture";
import { newMistakeDraftPayload } from "@/lib/preparation/mistake-drafts";
import { PreparationReadError } from "@/lib/preparation/real-client";
import type { PreparationRepository } from "@/lib/preparation/repository";
import type { ConfidenceCreateInput, ConfidencePatchInput, MistakeCreateInput, PreparationConfidence, PreparationDraftPutInput } from "@/lib/preparation/types";
import { AfterAttemptPreparation } from "./AfterAttempt";

vi.mock("next/link", async () => {
   const { createElement } = await import("react");
   return { default: ({ prefetch, ...props }: ComponentProps<"a"> & { prefetch?: boolean }) => createElement("a", { "data-prefetch": String(prefetch), ...props }) };
});

function repository(): PreparationRepository {
   return fixturePreparationRepository();
}

function renderAfter(repo = repository()) {
   render(<AfterAttemptPreparation attemptId="attempt-synthetic" contentId="problem.synthetic" repository={repo} />);
   return screen.findByLabelText(/What went wrong/);
}

describe("the after-attempt reflection", () => {
   it("saves confidence once against the Problem resource with the approved words", async () => {
      const repo = repository();
      const creates: ConfidenceCreateInput[] = [];
      const keys: (string | undefined)[] = [];
      const real = repo.createConfidence.bind(repo);
      repo.createConfidence = async (input, options) => {
         creates.push(input);
         keys.push(options?.idempotencyKey);
         return real(input, options);
      };
      await renderAfter(repo);
      fireEvent.click(screen.getByRole("button", { name: "Fairly" }));
      await screen.findByText("Saved. Tap another to change it.");
      expect(creates).toEqual([{ resource: { kind: "catalog_item", id: "problem.synthetic", schema_version: "in.prep-resource/1" }, level: 3 }]);
      expect(keys[0]).toMatch(/^cf[A-Za-z0-9_-]{14,62}$/);
   });

   it("reuses one create key on an uncertain confidence retry", async () => {
      const repo = repository();
      const keys: (string | undefined)[] = [];
      let fail = true;
      const real = repo.createConfidence.bind(repo);
      repo.createConfidence = async (input, options) => {
         keys.push(options?.idempotencyKey);
         if (fail) {
            fail = false;
            throw new PreparationReadError("network");
         }
         return real(input, options);
      };
      await renderAfter(repo);
      fireEvent.click(screen.getByRole("button", { name: "Mostly" }));
      expect(await screen.findByText(/Didn't save/)).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Try again" }));
      await screen.findByText("Saved. Tap another to change it.");
      expect(keys).toHaveLength(2);
      expect(keys[0]).toBe(keys[1]);
   });

   it("recovers a confidence_target_exists create by reading and patching the current row", async () => {
      const repo = repository();
      const existing: PreparationConfidence = {
         id: "6a1b2c3d-0000-4000-8000-000000000001",
         topic_key: null,
         resource: { kind: "catalog_item", id: "problem.synthetic", schema_version: "in.prep-resource/1" },
         level: 2,
         provenance: "manual",
         note: null,
         created_at: "2026-12-25T10:00:00Z",
         updated_at: "2026-12-25T10:00:00Z",
         version: 7,
      };
      let reads = 0;
      const realList = repo.listConfidence.bind(repo);
      repo.listConfidence = async () => {
         reads += 1;
         if (reads === 1) return { items: [], total: 0 };
         return { items: [existing], total: 1 };
      };
      repo.createConfidence = async () => {
         throw new PreparationReadError("write failed: 409", { conflict: true, code: "confidence_target_exists", status: 409 });
      };
      const patches: ConfidencePatchInput[] = [];
      repo.patchConfidence = async (id, patch) => {
         patches.push(patch);
         return { ...existing, level: patch.level ?? existing.level, version: existing.version + 1 };
      };
      await renderAfter(repo);
      fireEvent.click(screen.getByRole("button", { name: "Very" }));
      await screen.findByText("Saved. Tap another to change it.");
      expect(patches).toEqual([{ level: 5, version: 7 }]);
      expect(realList).toBeTypeOf("function");
   });

   it("restores a new-mistake draft without copying attempt or reference text", async () => {
      const repo = repository();
      await repo.putDraft("mistake:new", {
         schema_version: "in.prep-mistake-draft/1",
         payload: newMistakeDraftPayload({ title: "Forgot backpressure", detail: "Say what drops first.", topic_keys: ["failures"], status: "active", resource: { kind: "practice_attempt", id: "attempt-synthetic", schema_version: "in.prep-resource/1" }, source_kind: "practice_attempt" }),
         version: 0,
      });
      await renderAfter(repo);
      expect((screen.getByLabelText(/What went wrong/) as HTMLInputElement).value).toBe("Forgot backpressure");
      expect((screen.getByLabelText(/Next time I will/) as HTMLTextAreaElement).value).toBe("Say what drops first.");
      expect((screen.getByLabelText(/^Topics/) as HTMLInputElement).value).toBe("failures");
   });

   it("keeps the recovered draft's original resource context instead of attaching it to this attempt", async () => {
      const repo = repository();
      await repo.putDraft("mistake:new", {
         schema_version: "in.prep-mistake-draft/1",
         payload: newMistakeDraftPayload({ title: "Manual note", detail: "", topic_keys: [], status: "active", resource: null, source_kind: "manual" }),
         version: 0,
      });
      const creates: MistakeCreateInput[] = [];
      const realCreate = repo.createMistake.bind(repo);
      repo.createMistake = async (input, options) => {
         creates.push(input);
         return realCreate(input, options);
      };
      await renderAfter(repo);
      fireEvent.click(screen.getByRole("button", { name: "Save mistake" }));
      await screen.findByText("Back tomorrow", undefined, { timeout: 6000 });
      expect(creates).toHaveLength(1);
      expect(creates[0].resource).toBeNull();
      expect(creates[0].source_kind).toBe("manual");
   });

   it("autosaves one draft version for unchanged text and again only after another edit", async () => {
      const repo = repository();
      const puts: PreparationDraftPutInput[] = [];
      const realPut = repo.putDraft.bind(repo);
      repo.putDraft = async (key, input) => {
         if (key === "mistake:new") puts.push(input);
         return realPut(key, input);
      };
      await renderAfter(repo);
      fireEvent.change(screen.getByLabelText(/What went wrong/), { target: { value: "Missed a failure mode" } });
      await waitFor(() => expect(puts).toHaveLength(1), { timeout: 2000 });
      await act(async () => {
         await new Promise((resolve) => setTimeout(resolve, 1000));
      });
      expect(puts).toHaveLength(1);
      fireEvent.change(screen.getByLabelText(/Next time I will/), { target: { value: "Name what breaks first." } });
      await waitFor(() => expect(puts).toHaveLength(2), { timeout: 2000 });
   }, 10_000);

   it("writes a pending draft when the composer unmounts inside the autosave delay", async () => {
      const repo = repository();
      const puts: PreparationDraftPutInput[] = [];
      const realPut = repo.putDraft.bind(repo);
      repo.putDraft = async (key, input) => {
         puts.push(input);
         return realPut(key, input);
      };
      const view = render(<AfterAttemptPreparation attemptId="attempt-synthetic" contentId="problem.synthetic" repository={repo} />);
      await screen.findByLabelText(/What went wrong/);
      fireEvent.change(screen.getByLabelText(/What went wrong/), { target: { value: "Reflection typed just before leaving" } });
      view.unmount();
      await waitFor(() => expect(puts).toHaveLength(1));
      expect(puts[0].payload).toMatchObject({ title: "Reflection typed just before leaving", resource: { kind: "practice_attempt", id: "attempt-synthetic" } });
   });

   it("can autosave a partial draft before the required title exists", async () => {
      const repo = repository();
      const puts: PreparationDraftPutInput[] = [];
      const realPut = repo.putDraft.bind(repo);
      repo.putDraft = async (key, input) => {
         if (key === "mistake:new") puts.push(input);
         return realPut(key, input);
      };
      await renderAfter(repo);
      fireEvent.change(screen.getByLabelText(/Next time I will/), { target: { value: "Only the next step so far." } });
      await waitFor(() => expect(puts).toHaveLength(1), { timeout: 2000 });
      expect(puts[0].payload.detail).toBe("Only the next step so far.");
      expect(puts[0].payload).not.toHaveProperty("title");
   }, 10_000);

   it("final save flushes the draft, links the attempt and sends source_draft_version", async () => {
      const repo = repository();
      const puts: PreparationDraftPutInput[] = [];
      const creates: MistakeCreateInput[] = [];
      const realPut = repo.putDraft.bind(repo);
      repo.putDraft = async (key, input) => {
         if (key === "mistake:new") puts.push(input);
         return realPut(key, input);
      };
      const realCreate = repo.createMistake.bind(repo);
      repo.createMistake = async (input, options) => {
         creates.push(input);
         return realCreate(input, options);
      };
      await renderAfter(repo);
      fireEvent.change(screen.getByLabelText(/What went wrong/), { target: { value: "Forgot isolation" } });
      fireEvent.change(screen.getByLabelText(/^Topics/), { target: { value: "failures, sizing" } });
      fireEvent.change(screen.getByLabelText(/Next time I will/), { target: { value: "Name the blast radius." } });
      fireEvent.click(screen.getByRole("button", { name: "Save mistake" }));
      await screen.findByText("Back tomorrow", undefined, { timeout: 6000 });
      expect(puts).toHaveLength(1);
      expect(creates).toHaveLength(1);
      expect(creates[0]).toMatchObject({
         title: "Forgot isolation",
         detail: "Name the blast radius.",
         topic_keys: ["failures", "sizing"],
         source_kind: "practice_attempt",
         status: "active",
         resource: { kind: "practice_attempt", id: "attempt-synthetic", schema_version: "in.prep-resource/1" },
      });
      expect(creates[0].source_draft_version).toBeTypeOf("number");
      await expect(repo.readDraft("mistake:new")).rejects.toThrow();
   });

   it("keeps typed text through a draft conflict and saves the current words after re-reading", async () => {
      const repo = repository();
      const first = await repo.putDraft("mistake:new", {
         schema_version: "in.prep-mistake-draft/1",
         payload: newMistakeDraftPayload({ title: "Old draft", detail: "", topic_keys: [], status: "active", resource: null, source_kind: "practice_attempt" }),
         version: 0,
      });
      await renderAfter(repo);
      await repo.putDraft("mistake:new", {
         schema_version: "in.prep-mistake-draft/1",
         payload: newMistakeDraftPayload({ title: "Changed elsewhere", detail: "", topic_keys: [], status: "active", resource: null, source_kind: "practice_attempt" }),
         version: first.version,
      });
      fireEvent.change(screen.getByLabelText(/What went wrong/), { target: { value: "My newer words" } });
      expect(await screen.findByText(/The draft changed somewhere else/, {}, { timeout: 3000 })).toBeInTheDocument();
      expect((screen.getByLabelText(/What went wrong/) as HTMLInputElement).value).toBe("My newer words");
      fireEvent.click(screen.getByRole("button", { name: "Save my words as the draft" }));
      await waitFor(() => expect(screen.queryByText(/The draft changed somewhere else/)).toBeNull());
      fireEvent.click(screen.getByRole("button", { name: "Save mistake" }));
      await screen.findByText("Back tomorrow", undefined, { timeout: 6000 });
      expect((await repo.readDraft("mistake:new").catch(() => null))).toBeNull();
   }, 10_000);

   it("sends only one create when Save mistake is activated twice", async () => {
      const repo = repository();
      const realCreate = repo.createMistake.bind(repo);
      let calls = 0;
      let release!: () => void;
      const gate = new Promise<void>((resolve) => {
         release = resolve;
      });
      repo.createMistake = async (input, options) => {
         calls += 1;
         await gate;
         return realCreate(input, options);
      };
      await renderAfter(repo);
      fireEvent.change(screen.getByLabelText(/What went wrong/), { target: { value: "Double-save reflection" } });
      const save = screen.getByRole("button", { name: "Save mistake" });
      fireEvent.click(save);
      fireEvent.click(save);
      await waitFor(() => expect(calls).toBe(1));
      release();
      await screen.findByText("Back tomorrow", undefined, { timeout: 6000 });
      expect(calls).toBe(1);
   });

   it("does not retry blindly after an uncertain create key conflict", async () => {
      const repo = repository();
      repo.createMistake = async () => {
         throw new PreparationReadError("write failed: 409", { conflict: true, code: "idempotency_conflict", status: 409 });
      };
      await renderAfter(repo);
      fireEvent.change(screen.getByLabelText(/What went wrong/), { target: { value: "Changed after the first try" } });
      fireEvent.click(screen.getByRole("button", { name: "Save mistake" }));
      expect(await screen.findByText(/The first save may already have finished/)).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
      expect(screen.getByRole("button", { name: "Save mistake" })).toBeDisabled();
      expect(screen.getByRole("link", { name: "All mistakes" })).toBeInTheDocument();
   });

   it("keeps typed text and saves the mistake when the pre-051 server refuses the draft", async () => {
      const repo = repository();
      repo.putDraft = async () => {
         throw new PreparationReadError("write failed: 422", { code: "validation_error", status: 422 });
      };
      const creates: MistakeCreateInput[] = [];
      const realCreate = repo.createMistake.bind(repo);
      repo.createMistake = async (input, options) => {
         creates.push(input);
         return realCreate(input, options);
      };
      await renderAfter(repo);
      const title = screen.getByLabelText(/What went wrong/) as HTMLInputElement;
      fireEvent.change(title, { target: { value: "Missed the retry budget" } });
      fireEvent.click(screen.getByRole("button", { name: /Just keep it/ }));
      fireEvent.click(screen.getByRole("button", { name: "Save mistake" }));
      await screen.findByText("Kept, no revisit");
      expect(title.value).toBe("Missed the retry budget");
      expect(creates).toHaveLength(1);
      expect(creates[0].status).toBe("resolved");
      expect("source_draft_version" in creates[0]).toBe(false);
   });

   it("waits for an autosave already in flight before the final save", async () => {
      const repo = repository();
      const realPut = repo.putDraft.bind(repo);
      let calls = 0;
      let release!: () => void;
      const gate = new Promise<void>((resolve) => {
         release = resolve;
      });
      repo.putDraft = async (key, input) => {
         calls += 1;
         if (calls === 1) await gate;
         return realPut(key, input);
      };
      const creates: MistakeCreateInput[] = [];
      const realCreate = repo.createMistake.bind(repo);
      repo.createMistake = async (input, options) => {
         creates.push(input);
         return realCreate(input, options);
      };
      await renderAfter(repo);
      fireEvent.change(screen.getByLabelText(/What went wrong/), { target: { value: "Forgot the failure mode" } });
      await act(async () => {
         await new Promise((resolve) => setTimeout(resolve, 760));
      });
      await waitFor(() => expect(calls).toBe(1));
      fireEvent.click(screen.getByRole("button", { name: "Save mistake" }));
      await act(async () => {
         release();
      });
      await screen.findByText("Back tomorrow", undefined, { timeout: 6000 });
      expect(creates).toHaveLength(1);
      expect(creates[0].source_draft_version).toBeTypeOf("number");
   }, 10_000);

   it("disables the mistake form while the final save is in flight", async () => {
      const repo = repository();
      const realCreate = repo.createMistake.bind(repo);
      let release!: () => void;
      const gate = new Promise<void>((resolve) => {
         release = resolve;
      });
      repo.createMistake = async (input, options) => {
         await gate;
         return realCreate(input, options);
      };
      await renderAfter(repo);
      fireEvent.change(screen.getByLabelText(/What went wrong/), { target: { value: "In-flight save" } });
      fireEvent.click(screen.getByRole("button", { name: "Save mistake" }));
      await screen.findByRole("button", { name: "Saving…" });
      expect(screen.getByLabelText(/What went wrong/)).toBeDisabled();
      expect(screen.getByLabelText(/^Topics/)).toBeDisabled();
      expect(screen.getByLabelText(/Next time I will/)).toBeDisabled();
      expect(screen.getByRole("button", { name: /Tomorrow/ })).toBeDisabled();
      expect(screen.getByRole("button", { name: /Just keep it/ })).toBeDisabled();
      release();
      await screen.findByText("Back tomorrow", undefined, { timeout: 6000 });
   });

   it("replays the exact create body and key on an uncertain retry", async () => {
      const repo = repository();
      const realCreate = repo.createMistake.bind(repo);
      const keys: (string | undefined)[] = [];
      const bodies: MistakeCreateInput[] = [];
      let fail = true;
      repo.createMistake = async (input, options) => {
         keys.push(options?.idempotencyKey);
         bodies.push(input);
         if (fail) {
            fail = false;
            throw new PreparationReadError("network");
         }
         return realCreate(input, options);
      };
      await renderAfter(repo);
      fireEvent.change(screen.getByLabelText(/What went wrong/), { target: { value: "Uncertain retry" } });
      fireEvent.click(screen.getByRole("button", { name: "Save mistake" }));
      expect(await screen.findByText(/Didn't save/)).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Try again" }));
      await screen.findByText("Back tomorrow", undefined, { timeout: 6000 });
      expect(keys).toHaveLength(2);
      expect(keys[0]).toBe(keys[1]);
      expect(bodies).toHaveLength(2);
      expect(bodies[1]).toEqual(bodies[0]);
   });

   it("ignores the old link on an empty restored draft", async () => {
      const repo = repository();
      await repo.putDraft("mistake:new", {
         schema_version: "in.prep-mistake-draft/1",
         payload: newMistakeDraftPayload({ title: "", detail: "", topic_keys: [], status: "active", resource: { kind: "practice_attempt", id: "attempt-earlier", schema_version: "in.prep-resource/1" }, source_kind: "practice_attempt" }),
         version: 0,
      });
      const creates: MistakeCreateInput[] = [];
      const realCreate = repo.createMistake.bind(repo);
      repo.createMistake = async (input, options) => {
         creates.push(input);
         return realCreate(input, options);
      };
      await renderAfter(repo);
      expect(screen.queryByText(/Restored from an earlier note/)).toBeNull();
      fireEvent.change(screen.getByLabelText(/What went wrong/), { target: { value: "Fresh words after an empty draft" } });
      fireEvent.click(screen.getByRole("button", { name: "Save mistake" }));
      await screen.findByText("Back tomorrow", undefined, { timeout: 6000 });
      expect(creates).toHaveLength(1);
      expect(creates[0].resource).toMatchObject({ kind: "practice_attempt", id: "attempt-synthetic" });
   });

   it("clears the restored-draft notice when adding another note", async () => {
      const repo = repository();
      await repo.putDraft("mistake:new", {
         schema_version: "in.prep-mistake-draft/1",
         payload: newMistakeDraftPayload({ title: "Earlier restored note", detail: "", topic_keys: [], status: "active", resource: null, source_kind: "manual" }),
         version: 0,
      });
      await renderAfter(repo);
      expect(await screen.findByText(/Restored from an earlier note/)).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Save mistake" }));
      await screen.findByText("Back tomorrow", undefined, { timeout: 6000 });
      fireEvent.click(screen.getByRole("button", { name: "Add another" }));
      expect(screen.queryByText(/Restored from an earlier note/)).toBeNull();
      expect((screen.getByLabelText(/What went wrong/) as HTMLInputElement).value).toBe("");
   });

   it("offers start fresh for a restored draft and links the fresh note to this attempt", async () => {
      const repo = repository();
      await repo.putDraft("mistake:new", {
         schema_version: "in.prep-mistake-draft/1",
         payload: newMistakeDraftPayload({ title: "Earlier note", detail: "Old detail.", topic_keys: ["failures"], status: "active", resource: null, source_kind: "manual" }),
         version: 0,
      });
      const creates: MistakeCreateInput[] = [];
      const realCreate = repo.createMistake.bind(repo);
      repo.createMistake = async (input, options) => {
         creates.push(input);
         return realCreate(input, options);
      };
      await renderAfter(repo);
      expect(await screen.findByText(/Restored from an earlier note/)).toBeInTheDocument();
      expect((screen.getByLabelText(/What went wrong/) as HTMLInputElement).value).toBe("Earlier note");
      fireEvent.click(screen.getByRole("button", { name: "Start fresh" }));
      await waitFor(() => expect(screen.queryByText(/Restored from an earlier note/)).toBeNull());
      expect((screen.getByLabelText(/What went wrong/) as HTMLInputElement).value).toBe("");
      await waitFor(async () => {
         const draft = await repo.readDraft("mistake:new");
         expect(draft.payload.resource).toMatchObject({ kind: "practice_attempt", id: "attempt-synthetic" });
      });
      fireEvent.change(screen.getByLabelText(/What went wrong/), { target: { value: "Fresh note" } });
      fireEvent.click(screen.getByRole("button", { name: "Save mistake" }));
      await screen.findByText("Back tomorrow", undefined, { timeout: 6000 });
      expect(creates.at(-1)?.resource).toMatchObject({ kind: "practice_attempt", id: "attempt-synthetic" });
      expect(creates.at(-1)?.source_kind).toBe("practice_attempt");
   });
});

describe("the tab-close warning on the after-attempt composer", () => {
   function unloadWarning(): boolean {
      const event = new Event("beforeunload", { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
   }

   it("does not warn before anything is typed, warns on typed words until the draft sync lands", async () => {
      const repo = repository();
      const puts: PreparationDraftPutInput[] = [];
      const realPutDraft = repo.putDraft.bind(repo);
      repo.putDraft = async (key, input) => {
         puts.push(input);
         return realPutDraft(key, input);
      };
      await renderAfter(repo);
      expect(unloadWarning()).toBe(false);
      fireEvent.change(screen.getByLabelText(/What went wrong/), { target: { value: "Reflection typed for the guard" } });
      expect(unloadWarning()).toBe(true);
      await waitFor(() => expect(puts.length).toBeGreaterThan(0), { timeout: 2500 });
      await waitFor(() => expect(unloadWarning()).toBe(false), { timeout: 2500 });
   });

   it("keeps warning while the draft write cannot land", async () => {
      const repo = repository();
      repo.putDraft = async () => {
         throw new Error("synthetic outage");
      };
      await renderAfter(repo);
      fireEvent.change(screen.getByLabelText(/What went wrong/), { target: { value: "Reflection kept through the outage" } });
      await new Promise((resolve) => setTimeout(resolve, 900));
      expect(unloadWarning()).toBe(true);
      expect((screen.getByLabelText(/What went wrong/) as HTMLInputElement).value).toBe("Reflection kept through the outage");
   });

   it("clearing back to the synced empty draft does not disarm while the pre-clear write can still land", async () => {
      const repo = repository();
      const realPutDraft = repo.putDraft.bind(repo);
      let writeInFlight = false;
      let releaseWrite!: () => void;
      const gate = new Promise<void>((resolve) => {
         releaseWrite = resolve;
      });
      repo.putDraft = async (key, input) => {
         writeInFlight = true;
         await gate;
         return realPutDraft(key, input);
      };
      await renderAfter(repo);
      fireEvent.change(screen.getByLabelText(/What went wrong/), { target: { value: "Typed then cleared" } });
      await waitFor(() => expect(writeInFlight).toBe(true), { timeout: 2500 });
      await new Promise((resolve) => setTimeout(resolve, 50));
      // Clearing to exactly the last acknowledged draft while the pre-clear write is still in flight: the
      // write can still land and save the typed words, so closing must keep warning.
      fireEvent.change(screen.getByLabelText(/What went wrong/), { target: { value: "" } });
      expect(unloadWarning()).toBe(true);
      releaseWrite();
   });

   it("disarms once the mistake itself is saved", async () => {
      const repo = repository();
      await renderAfter(repo);
      fireEvent.change(screen.getByLabelText(/What went wrong/), { target: { value: "Reflection saved right away" } });
      expect(unloadWarning()).toBe(true);
      fireEvent.click(screen.getByRole("button", { name: "Save mistake" }));
      expect(await screen.findByText(/Saved/)).toBeInTheDocument();
      await waitFor(() => expect(unloadWarning()).toBe(false), { timeout: 2500 });
   });
});
