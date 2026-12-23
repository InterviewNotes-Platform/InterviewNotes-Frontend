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
      },
      lessons: [{ code: "L-CACHING", title: "Caching basics", href: "/lessons/caching" }],
      ...overrides,
   };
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
   // Wait for the loaded end state, never a wall-clock guess: the record load is asynchronous
   // IndexedDB work and a fixed timeout races the suite's CPU pressure (seen failing in a full
   // validation run while passing in isolation).
   render(<PastebackShowcase {...p} />);
   await waitFor(() => expect(document.querySelector("[data-pasteback-showcase]")).toBeTruthy());
}

describe("PastebackShowcase", () => {
   beforeEach(() => {
      vi.stubEnv("NEXT_PUBLIC_PRACTICE_PASTEBACK_ENABLED", "true");
      vi.stubGlobal("indexedDB", new IDBFactory());
      accessAnswers.clear();
      accessAnswers.set("L-CACHING", "free");
   });

   it("renders nothing when the flag is off", async () => {
      vi.stubEnv("NEXT_PUBLIC_PRACTICE_PASTEBACK_ENABLED", "");
      const { container } = render(<PastebackShowcase {...props()} />);
      await act(async () => {
         await new Promise((resolve) => setTimeout(resolve, 10));
      });
      expect(container.innerHTML).toBe("");
   });

   it("copies the assembled prompt and confirms", async () => {
      const writeText = vi.fn().mockResolvedValue(undefined);
      Object.assign(navigator, { clipboard: { writeText } });
      await renderReady(props());
      fireEvent.click(screen.getByRole("button", { name: "Copy the review prompt" }));
      await act(async () => {
         await Promise.resolve();
      });
      expect(writeText).toHaveBeenCalledTimes(1);
      const copied = writeText.mock.calls[0][0] as string;
      expect(copied).toContain("[INTERVIEWNOTES_SYSTEM_DESIGN_PROMPT_V1]");
      expect(copied).toContain("Who reads?");
      expect(screen.getAllByText("Copied").length).toBeGreaterThan(0);
   });

   it("opens the full prompt selected when the clipboard is blocked", async () => {
      Object.assign(navigator, { clipboard: { writeText: vi.fn().mockRejectedValue(new Error("denied")) } });
      await renderReady(props());
      fireEvent.click(screen.getByRole("button", { name: "Copy the review prompt" }));
      const area = (await screen.findByLabelText("The full review prompt")) as HTMLTextAreaElement;
      expect(area.value).toContain("[INTERVIEWNOTES_SYSTEM_DESIGN_PROMPT_V1]");
   });

   it("parses a strict reply, renders sections, and stores the record", async () => {
      await renderReady(props());
      fireEvent.change(screen.getByLabelText("Paste the reply from your chat"), { target: { value: STRICT_REPLY } });
      fireEvent.click(screen.getByRole("button", { name: "Show my review" }));
      await screen.findByText("clear decomposition");
      expect(screen.getByText(/Not checked by InterviewNotes/)).toBeTruthy();
      await waitFor(async () => expect((await loadPastebackRecord("user-a", "attempt-1"))?.parse_status).toBe("strict"));
      expect((await loadPastebackRecord("user-a", "attempt-1"))?.strengths).toEqual(["clear decomposition"]);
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
      await screen.findByText("clear decomposition");
      expect(screen.getByText("No gaps section in this reply")).toBeTruthy();
      expect(screen.getByText("No next steps section in this reply")).toBeTruthy();
      expect(screen.getByText(/wasn't in the exact format/)).toBeTruthy();
      await waitFor(async () => expect((await loadPastebackRecord("user-a", "attempt-1"))?.parse_status).toBe("fallback"));
      expect((await loadPastebackRecord("user-a", "attempt-1"))?.remaining_text).toContain("some other prose");
   });

   it("renders untrusted markup as plain text, never HTML", async () => {
      await renderReady(props());
      const evil = STRICT_REPLY.replace("clear decomposition", "<img src=x onerror=alert(1)>decomposition");
      fireEvent.change(screen.getByLabelText("Paste the reply from your chat"), { target: { value: evil } });
      fireEvent.click(screen.getByRole("button", { name: "Show my review" }));
      await screen.findByText("<img src=x onerror=alert(1)>decomposition");
      expect(document.querySelector("img")).toBeNull();
   });

   it("renders a gap stage tag as a jump button", async () => {
      const onGoToStage = vi.fn();
      await renderReady(props({ onGoToStage }));
      fireEvent.change(screen.getByLabelText("Paste the reply from your chat"), { target: { value: STRICT_REPLY } });
      fireEvent.click(screen.getByRole("button", { name: "Show my review" }));
      fireEvent.click(await screen.findByRole("button", { name: "Your stage 3 answer" }));
      expect(onGoToStage).toHaveBeenCalledWith("design");
   });

   it("links only the exact free-Lesson token in next steps", async () => {
      await renderReady(props());
      fireEvent.change(screen.getByLabelText("Paste the reply from your chat"), { target: { value: STRICT_REPLY } });
      fireEvent.click(screen.getByRole("button", { name: "Show my review" }));
      await screen.findAllByRole("link", { name: "Lesson: Caching basics" });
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
      await savePastebackRecord("user-a", "attempt-1", storedRecord({ next_steps_done: [0] }));
      await renderReady(props());
      expect(screen.getByText("clear decomposition")).toBeTruthy();
      expect(screen.getByText(/1 of 2 next steps done/)).toBeTruthy();
      expect(screen.getByText("Start here")).toBeTruthy();
   });

   it("ticks a next step and persists it in browser storage", async () => {
      await savePastebackRecord("user-a", "attempt-1", storedRecord());
      await renderReady(props());
      fireEvent.click(screen.getByText("add back-of-envelope numbers"));
      await waitFor(async () => expect((await loadPastebackRecord("user-a", "attempt-1"))?.next_steps_done).toEqual([1]));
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
      await waitFor(async () => expect(await loadPastebackRecord("user-a", "attempt-1")).toBeNull());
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
});
