import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
vi.mock("next/link", async () => {
   const { createElement } = await import("react");
   return {
      useLinkStatus: () => ({ pending: false }),
      default: ({ prefetch, ...props }: { href: string; prefetch?: boolean; children: React.ReactNode }) => createElement("a", { "data-prefetch": String(prefetch), ...props }),
   };
});
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => {} }) }));
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({ auth: { getSession: async () => ({ data: { session: null } }) } }) }));
import type { MixedMock, MockInterviewRoundGuidance } from "@/lib/preparation/types";
import type { PreparationRepository } from "@/lib/preparation/repository";
import { PreparationReadError } from "@/lib/preparation/real-client";
import { MockRoundCockpit, roundWorkHref } from "./MockRoundCockpit";

/* Same surface-availability rule as the begin tests: everything on, with the off-case removing one flag. */
process.env.NEXT_PUBLIC_PREP_ENABLED = "true";
process.env.NEXT_PUBLIC_PREPARATION_EXPERIENCE_ENABLED = "true";
process.env.NEXT_PUBLIC_DSA_CURRICULUM_ENABLED = "true";
process.env.NEXT_PUBLIC_PRACTICE_ENABLED = "true";
process.env.NEXT_PUBLIC_BEHAVIORAL_V2_ENABLED = "true";
process.env.NEXT_PUBLIC_BEHAVIORAL_V2_TEXT_MOCK_ENABLED = "true";
process.env.NEXT_PUBLIC_BEHAVIORAL_V2_SOURCE = "api";

function mock(overrides: Partial<MixedMock> = {}): MixedMock {
   return {
      id: "mixed-1",
      title: "A rehearsal",
      state: "active",
      current_position: 1,
      rounds: [
         { position: 1, mock_session_id: "session-1", category: "coding", duration_minutes: 45, state: "active", available: true, skipped_at: null },
         { position: 2, mock_session_id: "session-2", category: "system_design", duration_minutes: 45, state: "pending", available: true, skipped_at: null },
      ],
      timing: {
         planned_duration_minutes: 90,
         started_at: "2026-12-25T10:00:00Z",
         expires_at: new Date(Date.now() + 30 * 60 * 1000).toISOString(),
         remaining_ms: 30 * 60 * 1000,
         expired: false,
      },
      created_at: "2026-12-25T09:00:00Z",
      updated_at: "2026-12-25T10:00:00Z",
      abandoned_at: null,
      version: 3,
      ...overrides,
   };
}

const GUIDANCE: MockInterviewRoundGuidance[] = [
   {
      round_type: "dsa_coding",
      time_use_steps: ["Read the facts twice", "Say the shape of what you will build"],
      optional_followups: [],
      looking_back_prompts: { went_well: [], to_fix: [], try_next_time: [] },
   },
];

function repository(overrides: Partial<PreparationRepository> = {}): PreparationRepository {
   return {
      completeMockSession: vi.fn(async () => ({})),
      skipMockRound: vi.fn(async () => mock({ current_position: 2 })),
      stopMockSession: vi.fn(async () => ({})),
      readMixedMock: vi.fn(async () => mock()),
      readMockSession: vi.fn(async () => ({ link: null })),
      ...overrides,
   } as unknown as PreparationRepository;
}

describe("the in-round cockpit", () => {
   it("shows the ticking whole-mock clock while time remains", () => {
      render(<MockRoundCockpit mock={mock()} repository={repository()} guidance={null} onChanged={() => {}} />);
      expect(screen.getByRole("timer").textContent).toMatch(/29:|30:/);
      expect(screen.getByText(/left on the whole mock/)).toBeTruthy();
   });

   it("reads time up past zero without blocking anything", () => {
      const expired = mock({ timing: { ...mock().timing, expires_at: new Date(Date.now() - 5000).toISOString(), remaining_ms: 0 } });
      render(<MockRoundCockpit mock={expired} repository={repository()} guidance={null} onChanged={() => {}} />);
      expect(screen.getByText(/time is up/i)).toBeTruthy();
      expect(screen.getByRole("button", { name: "Finish this round" })).toBeTruthy();
   });

   it("says the clock has not started before the first round begins", () => {
      const unstarted = mock({ state: "configured", timing: { planned_duration_minutes: 90, started_at: null, expires_at: null, remaining_ms: null, expired: false } });
      render(<MockRoundCockpit mock={unstarted} repository={repository()} guidance={null} onChanged={() => {}} />);
      expect(screen.getByText(/clock starts when you begin the first round/)).toBeTruthy();
   });

   it("shows the written time-use steps for the current round only, matching dsa_coding to coding", () => {
      render(<MockRoundCockpit mock={mock()} repository={repository()} guidance={GUIDANCE} onChanged={() => {}} />);
      expect(screen.getByText("Read the facts twice")).toBeTruthy();
      expect(screen.queryByText(/full solution|checklist|rubric/i)).toBeNull();
   });

   it("links the round's practice surface by category", () => {
      expect(roundWorkHref("coding")).toBe("/prepare/dsa");
      expect(roundWorkHref("behavioral")).toBe("/prepare/behavioral");
      expect(roundWorkHref("system_design")).toBe("/practice");
   });

   it("finishes a running coding round by hand", async () => {
      const repo = repository();
      render(<MockRoundCockpit mock={mock()} repository={repo} guidance={null} onChanged={() => {}} />);
      fireEvent.click(screen.getByRole("button", { name: "Finish this round" }));
      await waitFor(() => expect(repo.completeMockSession).toHaveBeenCalledWith("session-1"));
      expect(repo.readMixedMock).toHaveBeenCalledWith("mixed-1");
   });

   it("offers skip only for a pending current round and never starts the next round by itself", async () => {
      const pendingCurrent = mock({ current_position: 2, rounds: [mock().rounds[0], { ...mock().rounds[1] }] });
      pendingCurrent.rounds[0] = { ...pendingCurrent.rounds[0], state: "completed" };
      const repo = repository();
      render(<MockRoundCockpit mock={pendingCurrent} repository={repo} guidance={null} onChanged={() => {}} />);
      expect(screen.getByRole("button", { name: "Skip this round" })).toBeTruthy();
      expect(screen.queryByRole("button", { name: /begin|start/i })).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "Skip this round" }));
      await waitFor(() => expect(repo.skipMockRound).toHaveBeenCalledWith("mixed-1", 2));
   });

   it("ends a running round without touching the learner's work", async () => {
      const repo = repository();
      render(<MockRoundCockpit mock={mock()} repository={repo} guidance={null} onChanged={() => {}} />);
      fireEvent.click(screen.getByRole("button", { name: "End the round" }));
      await waitFor(() => expect(repo.stopMockSession).toHaveBeenCalledWith("session-1"));
   });

   it("offers no manual finish for a design round, which ends at its attempt boundary", () => {
      const designCurrent = mock({ current_position: 2 });
      designCurrent.rounds[0] = { ...designCurrent.rounds[0], state: "completed" };
      designCurrent.rounds[1] = { ...designCurrent.rounds[1], state: "active" };
      render(<MockRoundCockpit mock={designCurrent} repository={repository()} guidance={null} onChanged={() => {}} />);
      expect(screen.queryByRole("button", { name: "Finish this round" })).toBeNull();
      expect(screen.getByRole("button", { name: "End the round" })).toBeTruthy();
   });

   it("a lost answer on finish re-reads the mock and says it could not be confirmed, never that nothing changed", async () => {
      const repo = repository({ completeMockSession: vi.fn(async () => { throw new Error("network"); }) as unknown as PreparationRepository["completeMockSession"] });
      render(<MockRoundCockpit mock={mock()} repository={repo} guidance={null} onChanged={() => {}} />);
      fireEvent.click(screen.getByRole("button", { name: "Finish this round" }));
      await waitFor(() => expect(screen.getByRole("alert").textContent).toMatch(/could not confirm/i));
      expect(screen.getByRole("alert").textContent).not.toMatch(/Nothing changed/);
      expect(repo.readMixedMock).toHaveBeenCalledWith("mixed-1");
   });

   it("a definite refusal on skip may say nothing changed", async () => {
      const repo = repository({
         skipMockRound: vi.fn(async () => {
            throw new PreparationReadError("invalid_transition", { status: 409, code: "invalid_transition" });
         }) as unknown as PreparationRepository["skipMockRound"],
      });
      const pendingFirst = mock({ current_position: 2, rounds: [mock().rounds[0], { ...mock().rounds[1], state: "pending" }] });
      render(<MockRoundCockpit mock={pendingFirst} repository={repo} guidance={null} onChanged={() => {}} />);
      fireEvent.click(screen.getByRole("button", { name: "Skip this round" }));
      await waitFor(() => expect(screen.getByRole("alert").textContent).toMatch(/Nothing changed/));
   });

   it("a lost answer on ending a round re-reads and says it could not be confirmed", async () => {
      const repo = repository({ stopMockSession: vi.fn(async () => { throw new Error("network"); }) as unknown as PreparationRepository["stopMockSession"] });
      render(<MockRoundCockpit mock={mock()} repository={repo} guidance={null} onChanged={() => {}} />);
      fireEvent.click(screen.getByRole("button", { name: "End the round" }));
      await waitFor(() => expect(screen.getByRole("alert").textContent).toMatch(/could not confirm/i));
      expect(repo.readMixedMock).toHaveBeenCalledWith("mixed-1");
   });

   it("an active round offers a deep link to its own linked work once the detail reads", async () => {
      const repo = repository({
         readMockSession: vi.fn(async () => ({
            link: { kind: "external_coding_problem", id: "row-1", created_at: "2026-12-25T10:00:00Z", available: true },
            question_reference: { kind: "dsa_bank_question", id: "dsa-two-sum" },
         })) as never,
      });
      render(<MockRoundCockpit mock={mock()} repository={repo} guidance={null} onChanged={() => {}} />);
      expect(await screen.findByRole("link", { name: /Reopen the round/ })).toHaveAttribute("href", "/prepare/dsa/questions/dsa-two-sum");
   });

   it("a behavioral link reopens the round's session and an unavailable link offers nothing", async () => {
      const repo = repository({
         readMockSession: vi.fn(async () => ({
            link: { kind: "behavioral_practice_session", id: "beh-9", created_at: "2026-12-25T10:00:00Z", available: true },
         })) as never,
      });
      const { unmount } = render(<MockRoundCockpit mock={mock()} repository={repo} guidance={null} onChanged={() => {}} />);
      expect(await screen.findByRole("link", { name: /Reopen the round/ })).toHaveAttribute("href", "/prepare/behavioral?practice_session=beh-9");
      unmount();
      const gone = repository({
         readMockSession: vi.fn(async () => ({ link: { kind: "behavioral_practice_session", id: "beh-9", created_at: "2026-12-25T10:00:00Z", available: false } })) as never,
      });
      render(<MockRoundCockpit mock={mock()} repository={gone} guidance={null} onChanged={() => {}} />);
      await waitFor(() => expect(gone.readMockSession).toHaveBeenCalled());
      expect(screen.queryByRole("link", { name: /Reopen the round/ })).toBeNull();
   });


   it("the resume link is never offered into a surface this deployment cannot host", async () => {
      const repo = repository({
         readMockSession: vi.fn(async () => ({
            link: { kind: "external_coding_problem", id: "row-1", created_at: "2026-12-25T10:00:00Z", available: true },
            question_reference: { kind: "dsa_bank_question", id: "dsa-two-sum" },
         })) as never,
      });
      const saved = process.env.NEXT_PUBLIC_DSA_CURRICULUM_ENABLED;
      delete process.env.NEXT_PUBLIC_DSA_CURRICULUM_ENABLED;
      try {
         render(<MockRoundCockpit mock={mock()} repository={repo} guidance={null} onChanged={() => {}} />);
         await waitFor(() => expect(repo.readMockSession).toHaveBeenCalled());
         expect(screen.queryByRole("link", { name: /Reopen the round/ })).toBeNull();
      } finally {
         if (saved !== undefined) process.env.NEXT_PUBLIC_DSA_CURRICULUM_ENABLED = saved;
      }
   });

});
