import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { MixedMock, MockLookbackLine } from "@/lib/preparation/types";
import type { PreparationRepository } from "@/lib/preparation/repository";
import { MockLookingBack, lookbackCopyText } from "./MockLookingBack";

function mock(overrides: Partial<MixedMock> = {}): MixedMock {
   return {
      id: "mixed-1",
      title: "A rehearsal",
      state: "completed",
      current_position: null,
      rounds: [
         { position: 1, mock_session_id: "session-1", category: "coding", duration_minutes: 45, state: "completed", available: true, skipped_at: null },
         { position: 2, mock_session_id: "session-2", category: "system_design", duration_minutes: 45, state: "skipped", available: true, skipped_at: "2026-12-25T11:00:00Z" },
      ],
      timing: { planned_duration_minutes: 90, started_at: "2026-12-25T10:00:00Z", expires_at: null, remaining_ms: null, expired: false },
      created_at: "2026-12-25T09:00:00Z",
      updated_at: "2026-12-25T11:00:00Z",
      abandoned_at: null,
      version: 4,
      ...overrides,
   };
}

function line(overrides: Partial<MockLookbackLine> = {}): MockLookbackLine {
   return {
      id: "line-1",
      mock_session_id: "session-1",
      mixed_mock_id: "mixed-1",
      round_position: 1,
      kind: "to_fix",
      text: "I rushed the facts",
      ticked: false,
      created_at: "2026-12-25T12:00:00Z",
      updated_at: "2026-12-25T12:00:00Z",
      version: 1,
      ...overrides,
   };
}

function repository(lines: MockLookbackLine[] = [], overrides: Partial<PreparationRepository> = {}): PreparationRepository {
   return {
      listMockLookbackLines: vi.fn(async () => ({ items: lines, total: lines.length })),
      createMockLookbackLine: vi.fn(async (input: unknown) => line({ ...(input as object) })),
      patchMockLookbackLine: vi.fn(async (_id: string, patch: { ticked: boolean }) => line({ ticked: patch.ticked })),
      deleteMockLookbackLine: vi.fn(async () => undefined),
      ...overrides,
   } as unknown as PreparationRepository;
}

const GUIDANCE = [
   {
      round_type: "dsa_coding" as const,
      time_use_steps: [],
      optional_followups: [],
      looking_back_prompts: { went_well: ["A synthetic went-well prompt."], to_fix: ["A synthetic to-fix prompt."], try_next_time: [] },
   },
];

describe("looking back", () => {
   it("offers the three sections only for rounds that ran, never for a skipped round", async () => {
      render(<MockLookingBack mock={mock()} repository={repository()} guidance={null} />);
      await waitFor(() => expect(screen.getByText("Round 1: Coding · 45 min")).toBeTruthy());
      expect(screen.queryByText(/Round 2: System design/)).toBeNull();
      expect(screen.getByText("What went well")).toBeTruthy();
      expect(screen.getByText("What to fix")).toBeTruthy();
      expect(screen.getByText("What to try next time")).toBeTruthy();
   });

   it("shows the written prompts when the content read serves them", async () => {
      render(<MockLookingBack mock={mock()} repository={repository()} guidance={GUIDANCE} />);
      await waitFor(() => expect(screen.getByText("A synthetic to-fix prompt.")).toBeTruthy());
   });

   it("writes a line against the round with its kind", async () => {
      const repo = repository();
      render(<MockLookingBack mock={mock()} repository={repo} guidance={null} />);
      await waitFor(() => expect(screen.getByLabelText("Add a line to What went well")).toBeTruthy());
      fireEvent.change(screen.getByLabelText("Add a line to What went well"), { target: { value: "Kept the whole problem in view" } });
      fireEvent.click(screen.getAllByRole("button", { name: "Add" })[0]);
      await waitFor(() => expect(repo.createMockLookbackLine).toHaveBeenCalledWith({ mock_session_id: "session-1", kind: "went_well", text: "Kept the whole problem in view" }));
   });

   it("ticks a to-fix line with the integer-version compare-and-set", async () => {
      const repo = repository([line()]);
      render(<MockLookingBack mock={mock()} repository={repo} guidance={null} />);
      await waitFor(() => expect(screen.getByText("I rushed the facts")).toBeTruthy());
      fireEvent.click(screen.getByLabelText('Mark "I rushed the facts" as worked on'));
      await waitFor(() => expect(repo.patchMockLookbackLine).toHaveBeenCalledWith("line-1", { ticked: true, version: 1 }));
   });

   it("removes a line with the version query", async () => {
      const repo = repository([line()]);
      render(<MockLookingBack mock={mock()} repository={repo} guidance={null} />);
      await waitFor(() => expect(screen.getByText("I rushed the facts")).toBeTruthy());
      fireEvent.click(screen.getByLabelText('Remove "I rushed the facts"'));
      await waitFor(() => expect(repo.deleteMockLookbackLine).toHaveBeenCalledWith("line-1", 1));
   });

   it("previews the exact copy text with the worked-on mark before copying", async () => {
      const lines = new Map([["session-1", [line({ kind: "went_well", text: "Stayed calm" }), line({ ticked: true })]]]);
      const text = lookbackCopyText(mock(), lines);
      expect(text).toContain('Looking back on my mock interview "A rehearsal"');
      expect(text).toContain("Round 1 (Coding, 45 min):");
      expect(text).toContain("- Stayed calm");
      expect(text).toContain("- I rushed the facts (worked on)");
      expect(text).not.toContain("Round 2");
      const repo = repository([line()]);
      render(<MockLookingBack mock={mock()} repository={repo} guidance={null} />);
      await waitFor(() => expect(screen.getByText("I rushed the facts")).toBeTruthy());
      fireEvent.click(screen.getByRole("button", { name: "Copy for my own AI" }));
      await waitFor(() => expect(screen.getByText(/Exactly this text goes to your clipboard/)).toBeTruthy());
      expect(screen.getByRole("button", { name: "Copy this text" })).toBeTruthy();
   });

   it("renders nothing when no round ran", () => {
      const unran = mock({ rounds: mock().rounds.map((round) => ({ ...round, state: "skipped" as const })) });
      const { container } = render(<MockLookingBack mock={unran} repository={repository()} guidance={null} />);
      expect(container).toBeEmptyDOMElement();
   });
});
