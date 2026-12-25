import { useState } from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { IDBFactory } from "fake-indexeddb";
import { PASTEBACK_STORAGE_VERSION, savePastebackRecord, loadPastebackRecord, type PastebackStorageRecord } from "@/lib/practice/pasteback/pastebackStorage";
import { PastebackShowcase, type PastebackShowcaseProps } from "./PastebackShowcase";

// The live-catalog access re-verification is a browser fetch; tests control it directly.
const accessAnswers = new Map<string, "free" | "not-free" | "unknown">();
vi.mock("@/lib/practice/pasteback/lessonAccess", () => ({
   checkLessonFreeAccess: async (slug: string) => accessAnswers.get(slug) ?? "unknown",
}));

const STRICT_REPLY = `INTERVIEWNOTES_EVALUATION_V1
{"format":"interviewnotes.system-design.evaluation.v1","strengths":["clear decomposition"],"gaps":["no sizing story [stage 3]"],"next_steps":["Read L-CACHING then retry","add back-of-envelope numbers"]}
END_INTERVIEWNOTES_EVALUATION_V1`;

function props(overrides: Partial<PastebackShowcaseProps> = {}): PastebackShowcaseProps {
   return {
      userId: "user-a",
      attemptId: "attempt-1",
      category: "system_design",
      assemble: {
         problemTitle: "Design a feed",
         targetSeniority: "senior",
         promptText: ["Build it."],
         stageWork: [{ position: "frame", fields: { clarifying_questions: "Who reads?" } }],
         assumptions: [],
         interviewEvents: [],
         diagramNodes: [],
         diagramEdges: [],
      diagramBoundaries: [],
      },
      lessons: [{ code: "L-CACHING", title: "Caching basics", href: "/lessons/caching" }],
      paste: "",
      onPasteChange: () => {},
      ...overrides,
   };
}

function Stateful(p: PastebackShowcaseProps) {
   // The draft is controlled in the component: tests exercise it through the same harness shape the loader uses.
   const [paste, setPaste] = useState(p.paste);
   return <PastebackShowcase {...p} paste={paste} onPasteChange={setPaste} />;
}

function storedRecord(overrides: Partial<PastebackStorageRecord> = {}): PastebackStorageRecord {
   return {
      storage_version: PASTEBACK_STORAGE_VERSION,
      prompt_version: "interviewnotes.system-design.copy-prompt.v1",
      reply_format_version: "interviewnotes.system-design.evaluation.v1",
      parse_status: "strict",
      strengths: ["clear decomposition"],
      gaps: ["no sizing story [stage 3]"],
      next_steps: ["Read L-CACHING then retry", "add back-of-envelope numbers"],
      remaining_text: "",
      source_character_count: 500,
      created_at: "2026-12-23T00:00:00.000Z",
      updated_at: "2026-12-23T00:00:00.000Z",
      ...overrides,
   };
}

async function renderReady(p: PastebackShowcaseProps) {
   const { container } = render(<Stateful {...p} />);
   // Readiness is asynchronous (catalog re-verification, storage): the component renders nothing while loading,
   // so the state to wait on is any content at all — never a fixed clock slice, which machine load decides.
   await waitFor(() => expect(container.innerHTML).not.toBe(""));
}

describe("PastebackShowcase", () => {
   beforeEach(() => {
      vi.stubEnv("NEXT_PUBLIC_PRACTICE_PASTEBACK_ENABLED", "true");
      vi.stubGlobal("indexedDB", new IDBFactory());
      accessAnswers.clear();
      accessAnswers.set("L-CACHING", "free");
   });

   it("offers no copy control anywhere while a submitted-work load has failed (contract §2.2)", async () => {
      await renderReady(props({ copyBlocker: { onRetry: () => {} } }));
      expect(screen.queryByText("Copy the review prompt")).toBeNull();
      expect(screen.queryByText("Preview the full prompt")).toBeNull();
      expect(screen.getByRole("button", { name: "Try loading it again" })).toBeTruthy();
      // The character count is part of the copying surface and is hidden with it.
      expect(screen.queryByText(/\/s*\/\s*64,000 characters/)).toBeNull();
   });

   it("the sharing disclosure names the evaluation instructions and the Lesson codes and titles", async () => {
      const { SHARING_DISCLOSURE_ITEMS } = await import("@/lib/practice/pasteback/assemblePrompt");
      expect(SHARING_DISCLOSURE_ITEMS.join(" ")).toMatch(/instruction/i);
      expect(SHARING_DISCLOSURE_ITEMS.join(" ")).toMatch(/codes and titles/i);
   });

   it("renders nothing when the flag is off", async () => {
      vi.stubEnv("NEXT_PUBLIC_PRACTICE_PASTEBACK_ENABLED", "");
      const { container } = render(<Stateful {...props()} />);
      await act(async () => {
         await new Promise((resolve) => setTimeout(resolve, 10));
      });
      expect(container.innerHTML).toBe("");
   });

   it("copies the assembled prompt and confirms", async () => {
      const writeText = vi.fn().mockResolvedValue(undefined);
      Object.assign(navigator, { clipboard: { writeText } });
      await renderReady(props());
      fireEvent.click(screen.getAllByRole("button", { name: "Copy the review prompt" }).at(-1)!);
      await act(async () => {
         await Promise.resolve();
      });
      expect(writeText).toHaveBeenCalledTimes(1);
      const copied = writeText.mock.calls[0][0] as string;
      expect(copied).toContain("[INTERVIEWNOTES_SYSTEM_DESIGN_PROMPT_V1]");
      expect(copied).toContain("Who reads?");
      expect(screen.getAllByText("Copied").length).toBeGreaterThan(0);
   });

   it("a shown reply is consumed: replacing it opens an empty paste box, not the old text", async () => {
      await renderReady(props());
      fireEvent.change(screen.getByLabelText("Paste the reply from your chat"), { target: { value: STRICT_REPLY } });
      fireEvent.click(screen.getByRole("button", { name: "Show my review" }));
      await act(async () => {
         await new Promise((resolve) => setTimeout(resolve, 20));
      });
      // Replace the saved review: the compose box starts empty because the shown paste was consumed
      // into the record — an unsubmitted draft, by contrast, is never cleared by this path.
      fireEvent.click(screen.getByRole("button", { name: /paste a different reply|Replace/i }));
      await act(async () => {
         await Promise.resolve();
      });
      const confirm = screen.queryByRole("button", { name: "Yes, paste a different reply" });
      if (confirm) {
         fireEvent.click(confirm);
         await act(async () => {
            await Promise.resolve();
         });
      }
      expect((screen.getByLabelText("Paste the reply from your chat") as HTMLTextAreaElement).value).toBe("");
   });

   it("opens the full prompt selected when the clipboard is blocked", async () => {
      Object.assign(navigator, { clipboard: { writeText: vi.fn().mockRejectedValue(new Error("denied")) } });
      await renderReady(props());
      fireEvent.click(screen.getAllByRole("button", { name: "Copy the review prompt" }).at(-1)!);
      await act(async () => {
         await new Promise((resolve) => setTimeout(resolve, 30));
      });
      const area = screen.getByLabelText("The full review prompt") as HTMLTextAreaElement;
      expect(area.value).toContain("[INTERVIEWNOTES_SYSTEM_DESIGN_PROMPT_V1]");
   });

   it("parses a strict reply, renders sections, and stores the record", async () => {
      await renderReady(props());
      fireEvent.change(screen.getByLabelText("Paste the reply from your chat"), { target: { value: STRICT_REPLY } });
      fireEvent.click(screen.getByRole("button", { name: "Show my review" }));
      await act(async () => {
         await new Promise((resolve) => setTimeout(resolve, 20));
      });
      expect(screen.getByText("clear decomposition")).toBeTruthy();
      expect(screen.getByText(/Not checked by InterviewNotes/)).toBeTruthy();
      const stored = await loadPastebackRecord("user-a", "attempt-1");
      expect(stored?.parse_status).toBe("strict");
      expect(stored?.strengths).toEqual(["clear decomposition"]);
   });

   it("disables the next-step ticks when the review could not be saved", async () => {
      await renderReady(props());
      // Storage failure still shows the review, but ticks cannot persist — the boxes must not pretend to work.
      vi.stubGlobal("indexedDB", undefined);
      fireEvent.change(screen.getByLabelText("Paste the reply from your chat"), { target: { value: STRICT_REPLY } });
      fireEvent.click(screen.getByRole("button", { name: "Show my review" }));
      await act(async () => {
         await new Promise((resolve) => setTimeout(resolve, 20));
      });
      expect(screen.getByText("clear decomposition")).toBeTruthy();
      for (const box of screen.getAllByRole("checkbox")) expect(box).toBeDisabled();
      // The reason is stated in one line, and the rows no longer invite a click.
      expect(screen.getByText(/You can’t tick steps while this browser isn’t saving reviews/)).toBeTruthy();
      for (const box of screen.getAllByRole("checkbox")) {
         expect(box.closest("label")?.className).not.toContain("cursor-pointer");
      }
   });

   it("rejects a paste of the prompt itself", async () => {
      await renderReady(props());
      fireEvent.change(screen.getByLabelText("Paste the reply from your chat"), { target: { value: "[INTERVIEWNOTES_SYSTEM_DESIGN_PROMPT_V1]\nrest" } });
      fireEvent.click(screen.getByRole("button", { name: "Show my review" }));
      await act(async () => {
         await Promise.resolve();
      });
      expect(screen.getByRole("alert").textContent).toContain("looks like the prompt");
      expect(await loadPastebackRecord("user-a", "attempt-1")).toBeNull();
   });

   it("rejects an over-cap paste whole", async () => {
      await renderReady(props());
      fireEvent.change(screen.getByLabelText("Paste the reply from your chat"), { target: { value: "x".repeat(32_001) } });
      fireEvent.click(screen.getByRole("button", { name: "Show my review" }));
      await act(async () => {
         await Promise.resolve();
      });
      expect(screen.getByRole("alert").textContent).toContain("too long");
      expect(await loadPastebackRecord("user-a", "attempt-1")).toBeNull();
   });

   it("refuses dropped files", async () => {
      await renderReady(props());
      const area = screen.getByLabelText("Paste the reply from your chat");
      fireEvent.drop(area, { dataTransfer: { files: [new File(["x"], "a.txt")] } });
      expect(screen.getByRole("alert").textContent).toContain("Files can't be added");
   });

   it("presents an off-format reply as fallback with missing sections named", async () => {
      await renderReady(props());
      fireEvent.change(screen.getByLabelText("Paste the reply from your chat"), { target: { value: "some other prose\n\nStrengths\n- clear decomposition" } });
      fireEvent.click(screen.getByRole("button", { name: "Show my review" }));
      await act(async () => {
         await new Promise((resolve) => setTimeout(resolve, 20));
      });
      expect(screen.getByText("clear decomposition")).toBeTruthy();
      expect(screen.getByText("No gaps section in this reply")).toBeTruthy();
      expect(screen.getByText("No next steps section in this reply")).toBeTruthy();
      expect(screen.getByText(/wasn't in the exact format/)).toBeTruthy();
      const stored = await loadPastebackRecord("user-a", "attempt-1");
      expect(stored?.parse_status).toBe("fallback");
      expect(stored?.remaining_text).toContain("some other prose");
   });

   it("renders untrusted markup as plain text, never HTML", async () => {
      await renderReady(props());
      const evil = STRICT_REPLY.replace("clear decomposition", "<img src=x onerror=alert(1)>decomposition");
      fireEvent.change(screen.getByLabelText("Paste the reply from your chat"), { target: { value: evil } });
      fireEvent.click(screen.getByRole("button", { name: "Show my review" }));
      await act(async () => {
         await new Promise((resolve) => setTimeout(resolve, 20));
      });
      expect(document.querySelector("img")).toBeNull();
      expect(screen.getByText("<img src=x onerror=alert(1)>decomposition")).toBeTruthy();
   });

   it("renders a gap stage tag as a jump button", async () => {
      const onGoToStage = vi.fn();
      await renderReady(props({ onGoToStage }));
      fireEvent.change(screen.getByLabelText("Paste the reply from your chat"), { target: { value: STRICT_REPLY } });
      fireEvent.click(screen.getByRole("button", { name: "Show my review" }));
      await act(async () => {
         await new Promise((resolve) => setTimeout(resolve, 20));
      });
      fireEvent.click(screen.getByRole("button", { name: "Your stage 3 answer" }));
      expect(onGoToStage).toHaveBeenCalledWith("design");
   });

   it("links only the exact free-Lesson token in next steps", async () => {
      await renderReady(props());
      fireEvent.change(screen.getByLabelText("Paste the reply from your chat"), { target: { value: STRICT_REPLY } });
      fireEvent.click(screen.getByRole("button", { name: "Show my review" }));
      await act(async () => {
         await new Promise((resolve) => setTimeout(resolve, 20));
      });
      const links = screen.getAllByRole("link", { name: "Lesson: Caching basics" });
      expect(links.length).toBeGreaterThan(0);
      expect((links[0] as HTMLAnchorElement).getAttribute("href")).toBe("/lessons/caching");
   });

   it("an unverified or no-longer-free code fails closed as plain text", async () => {
      accessAnswers.set("L-CACHING", "not-free");
      await renderReady(props());
      fireEvent.change(screen.getByLabelText("Paste the reply from your chat"), { target: { value: STRICT_REPLY } });
      fireEvent.click(screen.getByRole("button", { name: "Show my review" }));
      await screen.findByText("clear decomposition");
      expect(screen.queryByRole("link", { name: "Lesson: Caching basics" })).toBeNull();
   });

   it("shows the stored record on return with the one-line summary", async () => {
      await savePastebackRecord("user-a", "attempt-1", storedRecord({ next_steps_done: [0], summary: "A solid answer overall with sizing gaps." }));
      await renderReady(props());
      expect(screen.getByText("clear decomposition")).toBeTruthy();
      expect(screen.getByText(/1 of 2 next steps done/)).toBeTruthy();
      expect(screen.getByText("Start here")).toBeTruthy();
      const summary = document.querySelector("[data-reply-summary]");
      expect(summary?.textContent).toBe("A solid answer overall with sizing gaps.");
   });

   it("a strict paste with a summary shows it before the counts and saves the copy-prompt v3 version", async () => {
      const withSummary = STRICT_REPLY.replace(
         '"strengths":["clear decomposition"]',
         '"summary":"A solid answer overall.","strengths":["clear decomposition"]'
      );
      await renderReady(props());
      fireEvent.change(screen.getByLabelText("Paste the reply from your chat"), { target: { value: withSummary } });
      fireEvent.click(screen.getByRole("button", { name: "Show my review" }));
      await act(async () => {
         await new Promise((resolve) => setTimeout(resolve, 20));
      });
      expect(document.querySelector("[data-reply-summary]")?.textContent).toBe("A solid answer overall.");
      const stored = await loadPastebackRecord("user-a", "attempt-1");
      expect(stored?.prompt_version).toBe("interviewnotes.system-design.copy-prompt.v3");
      expect(stored?.summary).toBe("A solid answer overall.");
   });

   it("a copy blocker replaces the copy step with the honest retry control", async () => {
      const onRetry = vi.fn();
      await renderReady(props({ copyBlocker: { onRetry } }));
      expect(screen.getByText(/copying is unavailable/)).toBeTruthy();
      expect(screen.queryByRole("button", { name: /Copy the prompt/i })).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "Try loading it again" }));
      expect(onRetry).toHaveBeenCalledTimes(1);
   });

   it("ticks a next step and persists it in browser storage", async () => {
      await savePastebackRecord("user-a", "attempt-1", storedRecord());
      await renderReady(props());
      fireEvent.click(screen.getByText("add back-of-envelope numbers"));
      await act(async () => {
         await new Promise((resolve) => setTimeout(resolve, 20));
      });
      const stored = await loadPastebackRecord("user-a", "attempt-1");
      expect(stored?.next_steps_done).toEqual([1]);
   });

   it("replace flow asks for confirmation then returns to compose", async () => {
      await savePastebackRecord("user-a", "attempt-1", storedRecord());
      await renderReady(props());
      fireEvent.click(screen.getByRole("button", { name: "Paste a different reply" }));
      expect(screen.getByRole("group")).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: "Yes, paste a different reply" }));
      expect(screen.getByLabelText("Paste the reply from your chat")).toBeTruthy();
   });

   it("remove flow asks for confirmation and clears the record", async () => {
      await savePastebackRecord("user-a", "attempt-1", storedRecord());
      await renderReady(props());
      fireEvent.click(screen.getByRole("button", { name: "Remove from this browser" }));
      expect(screen.getByRole("group")).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: "Remove from this browser" }));
      await act(async () => {
         await new Promise((resolve) => setTimeout(resolve, 20));
      });
      expect(await loadPastebackRecord("user-a", "attempt-1")).toBeNull();
      expect(screen.getByLabelText("Paste the reply from your chat")).toBeTruthy();
   });

   it("focus in a confirmation lands on the non-destructive choice, so a held Enter key cannot repeat-fire the destructive action", async () => {
      // A learner who holds Enter on the trigger keeps generating key repeats; whatever is focused
      // next receives them. The first focused button in either confirm must be the safe choice.
      await savePastebackRecord("user-a", "attempt-1", storedRecord());
      await renderReady(props());
      fireEvent.click(screen.getByRole("button", { name: "Remove from this browser" }));
      expect(document.activeElement?.textContent).toBe("Keep it");
      fireEvent.click(screen.getByRole("button", { name: "Keep it" }));
      fireEvent.click(screen.getByRole("button", { name: "Paste a different reply" }));
      expect(document.activeElement?.textContent).toBe("Keep the current one");
   });

   it("shows the advisory format check without blocking", async () => {
      await renderReady(props());
      fireEvent.change(screen.getByLabelText("Paste the reply from your chat"), { target: { value: STRICT_REPLY } });
      expect(screen.getByText("What we found")).toBeTruthy();
      expect(screen.getByText(/Strengths found/)).toBeTruthy();
   });

   it("the sharing preview is visible without opening anything and carries the exact disclosure", async () => {
      await renderReady(props());
      const preview = document.querySelector("[data-sharing-preview]");
      expect(preview).toBeTruthy();
      expect(preview!.textContent).toContain("What you're sharing with your chat");
      expect(preview!.textContent).toContain("You send this yourself, to a chat you choose.");
      expect(preview!.textContent).toContain("Reference answers");
      // Nothing collapsible hides it: the preview itself is not inside a details element.
      expect(preview!.closest("details")).toBeNull();
   });

   it("shows the prompt's own character count against the cap", async () => {
      await renderReady(props());
      expect(screen.getByText(/\/s*\/\\s64,000\\scharacters|64,000 characters/)).toBeTruthy();
   });

   it("the result view carries the counts summary built from the reply itself", async () => {
      const p = props();
      await savePastebackRecord(p.userId, p.attemptId, storedRecord());
      await renderReady(p);
      const counts = document.querySelector("[data-reply-counts]");
      expect(counts).toBeTruthy();
      expect(counts!.textContent).toContain("1");
      expect(counts!.textContent).toContain("strengths");
      expect(counts!.textContent).toContain("gaps");
      expect(counts!.textContent).toContain("next steps, in order");
      expect(counts!.textContent).toContain("linked to your stages");
   });

   it("a successful paste shows the completion message, which is then removed", async () => {
      await renderReady(props());
      fireEvent.change(screen.getByLabelText("Paste the reply from your chat"), { target: { value: STRICT_REPLY } });
      fireEvent.click(screen.getByRole("button", { name: "Show my review" }));
      await act(async () => {
         await new Promise((resolve) => setTimeout(resolve, 30));
      });
      expect(screen.getByText("Review added. Saved in this browser.")).toBeTruthy();
      // The message is transient (approved design: about four seconds, then removed): the timer is real.
      await act(async () => {
         await new Promise((resolve) => setTimeout(resolve, 4300));
      });
      expect(screen.queryByText("Review added. Saved in this browser.")).toBeNull();
   });

});
