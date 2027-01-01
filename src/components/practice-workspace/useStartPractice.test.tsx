import { renderHook, act, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => {} }) }));
vi.mock("@/lib/practice/practiced", () => ({ markPracticed: () => {} }));
import type { PracticeClient } from "@/lib/practice-workspace/client";
import { useStartPractice } from "./useStartPractice";

const ACCEPTED = {
   practice_data: { state: "accepted", required_version: "2026-11-26", accepted_version: "2026-11-26", accepted_at: "2026-12-25T09:00:00Z", withdrawn_at: null },
   practice_ai: { state: "accepted", required_version: "practice-ai-v1", accepted_version: "practice-ai-v1", accepted_at: "2026-12-25T09:00:00Z", withdrawn_at: null },
};

function clientWith(bodies: Record<string, unknown>[], createAnswers: unknown[]): PracticeClient {
   return {
      getConsent: vi.fn(async () => ({ status: "ok", data: ACCEPTED })),
      getPreference: vi.fn(async () => ({ status: "ok", data: { version: 0 } })),
      putPreference: vi.fn(async () => ({ status: "ok", data: {} })),
      createAttempt: vi.fn(async (body: Record<string, unknown>) => {
         bodies.push(body);
         const answer = createAnswers.shift();
         return answer ?? { status: "ok", data: { id: "attempt-1" } };
      }),
   } as unknown as PracticeClient;
}

describe("the start-attempt operation with a mock round linked", () => {
   it("keeps the round wrapper id across the stale-consent re-entry", async () => {
      const bodies: Record<string, unknown>[] = [];
      const client = clientWith(bodies, [
         { status: "failed", httpStatus: 409, code: "consent_version_stale", documentId: "practice-data", requiredVersion: "2026-11-26" },
         { status: "ok", data: { id: "attempt-1" } },
      ]);
      const signal = new AbortController().signal;
      const { result } = renderHook(() => useStartPractice({ contentId: "problem.harness", client, signal }));
      await act(async () => {
         await result.current.begin("mid", "self", "interview", 45, "session-1");
      });
      await waitFor(() => expect(bodies.length).toBe(2));
      // Both creates — the first refused as stale and the retried one — carry the round wrapper: the re-entry
      // never drops it into a standalone attempt while the round stays pending.
      expect(bodies[0]).toMatchObject({ preparation_mock_session_id: "session-1", practice_format: "interview", time_limit_minutes: 45 });
      expect(bodies[1]).toMatchObject({ preparation_mock_session_id: "session-1" });
   });

   it("reads the 422 field-error plan refusal on the attempt create", async () => {
      const bodies: Record<string, unknown>[] = [];
      const client = clientWith(bodies, [
         { status: "failed", httpStatus: 422, code: "validation_error", fields: [{ field: "preparation_mock_session_id", reason: "subscription_required" }] },
      ]);
      const signal = new AbortController().signal;
      const { result } = renderHook(() => useStartPractice({ contentId: "problem.harness", client, signal }));
      await act(async () => {
         await result.current.begin("mid", "self", "interview", 45, "session-1");
      });
      await waitFor(() => expect(result.current.step.kind).toBe("failed"));
      expect(result.current.step).toMatchObject({ message: expect.stringMatching(/needs the paid plan/) });
   });
   it("creates a standalone attempt when no round is linked", async () => {
      const bodies: Record<string, unknown>[] = [];
      const client = clientWith(bodies, []);
      const signal = new AbortController().signal;
      const { result } = renderHook(() => useStartPractice({ contentId: "problem.harness", client, signal }));
      await act(async () => {
         await result.current.begin("mid", "self");
      });
      await waitFor(() => expect(bodies.length).toBe(1));
      expect(bodies[0]).not.toHaveProperty("preparation_mock_session_id");
   });
});
