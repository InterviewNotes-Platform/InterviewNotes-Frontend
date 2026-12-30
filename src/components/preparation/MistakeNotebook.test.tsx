import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
const session = vi.hoisted(() => ({ signedIn: true }));
vi.mock("@/lib/supabase/client", () => ({
   createClient: () => ({ auth: { getSession: () => Promise.resolve({ data: { session: session.signedIn ? { user: { id: "tester" } } : null }, error: null }) } }),
}));
import { fixturePreparationRepository } from "@/lib/preparation/fixture";
import { PreparationReadError } from "@/lib/preparation/real-client";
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

   it("reuses one write key when a retained mistake draft is reopened after an uncertain failure", async () => {
      const repository = fixturePreparationRepository("new");
      const real = repository.createMistake.bind(repository);
      const keys: (string | undefined)[] = [];
      let fail = true;
      repository.createMistake = async (input, options) => {
         keys.push(options?.idempotencyKey);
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
      expect(patches[0]).toEqual({ title: "Synthetic edited mistake", detail: "Use a versioned namespace.", topic_keys: ["caching", "custom concern"], version: 3 });
      expect(await screen.findByRole("button", { name: /Synthetic edited mistake/ })).toBeInTheDocument();
   });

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
      expect(patches[1]).toEqual({ title: "Synthetic conflict edit", version: 4 });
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
      expect(patches[1]).toEqual({ title: "Synthetic corrected retry", version: 3 });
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
      expect(calls).toBe(1);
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
