import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
vi.mock("next/link", async () => {
   const { createElement } = await import("react");
   return {
      useLinkStatus: () => ({ pending: false }),
      default: ({ prefetch, ...props }: { href: string; prefetch?: boolean; children: React.ReactNode }) => createElement("a", { "data-prefetch": String(prefetch), ...props }),
   };
});
const pushed: string[] = [];
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: (href: string) => pushed.push(href) }) }));
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({ auth: { getSession: async () => ({ data: { session: null } }) } }) }));
import type { MixedMock, MixedMockRound, MockSession } from "@/lib/preparation/types";
import type { PreparationRepository } from "@/lib/preparation/repository";
import type { DsaRepository } from "@/lib/preparation/dsa-repository";
import { DsaReadError } from "@/lib/preparation/dsa-repository";
import type { BehavioralClient } from "@/lib/behavioral-v2/client";
import type { PracticeSession } from "@/components/practice-workspace/practiceSession";
import { MockBeginRound } from "./MockBeginRound";

function round(overrides: Partial<MixedMockRound> = {}): MixedMockRound {
   return { position: 1, mock_session_id: "session-1", category: "coding", duration_minutes: 45, state: "pending", available: true, skipped_at: null, ...overrides };
}

function mock(): MixedMock {
   return {
      id: "mixed-1",
      title: null,
      state: "configured",
      current_position: 1,
      rounds: [round()],
      timing: { planned_duration_minutes: 45, started_at: null, expires_at: null, remaining_ms: null, expired: false },
      created_at: "",
      updated_at: "",
      abandoned_at: null,
      version: 1,
   };
}

function detail(reference: MockSession["question_reference"]): MockSession {
   return { question_reference: reference } as unknown as MockSession;
}

function repository(reference: MockSession["question_reference"], freshMock?: MixedMock): PreparationRepository {
   return {
      readMockSession: vi.fn(async () => detail(reference)),
      readMixedMock: vi.fn(async () => freshMock ?? mock()),
   } as unknown as PreparationRepository;
}

function practiceSessionDouble(capability: unknown): { session: PracticeSession; client: { capability: ReturnType<typeof vi.fn> } } {
   // The begin dialog reads consent and preference after the capability answer — the double answers them
   // benignly or the post-test settle throws into the next file as an unhandled error.
   const client = {
      capability: vi.fn(async () => capability),
      getPreference: vi.fn(async () => ({ status: "ok", data: { version: 0 } })),
      putPreference: vi.fn(async () => ({ status: "ok", data: { version: 1 } })),
      getConsent: vi.fn(async () => ({ status: "ok", data: { documents: [] } })),
   };
   return { session: { client, signal: new AbortController().signal, owner: null } as unknown as PracticeSession, client };
}

function dsaRepo(answer: unknown): DsaRepository {
   return {
      startQuestion: vi.fn(async (_questionId: string, _options?: unknown) => {
         if (answer instanceof Error) throw answer;
         return answer;
      }),
   } as unknown as DsaRepository;
}

const CREATED = { outcome: "created", row: {}, candidates: [] };

function behavioralClient(result: unknown): BehavioralClient {
   return { createPracticeSession: vi.fn(async () => result) } as unknown as BehavioralClient;
}

describe("beginning a mock round", () => {
   it("passes the round wrapper id with the question start and opens the question page", async () => {
      pushed.length = 0;
      const dsa = dsaRepo(CREATED);
      render(<MockBeginRound mock={mock()} round={round()} repository={repository({ kind: "dsa_bank_question", id: "IN-DSA-005" })} dsa={dsa} onActivated={() => {}} />);
      fireEvent.click(screen.getByRole("button", { name: "Begin the round" }));
      await waitFor(() => expect(pushed).toEqual(["/prepare/dsa/questions/IN-DSA-005"]));
      expect(dsa.startQuestion).toHaveBeenCalledWith("IN-DSA-005", expect.objectContaining({ mockSessionId: "session-1" }));
   });

   it("offers the link-or-fresh choice when the server asks, and carries the decision back with the wrapper id", async () => {
      pushed.length = 0;
      const dsa = dsaRepo({ outcome: "choice_required", row: null, candidates: [{ row_id: "row-9", url: "https://tracker.invalid/1", title: "Two sum tracker", status: "solved", created_at: "" }] });
      render(<MockBeginRound mock={mock()} round={round()} repository={repository({ kind: "dsa_bank_question", id: "IN-DSA-005" })} dsa={dsa} onActivated={() => {}} />);
      fireEvent.click(screen.getByRole("button", { name: "Begin the round" }));
      await screen.findByText("Two sum tracker");
      (dsa.startQuestion as ReturnType<typeof vi.fn>).mockResolvedValueOnce({ outcome: "linked", row: {}, candidates: [] });
      fireEvent.click(screen.getByRole("button", { name: "Link this work" }));
      await waitFor(() => expect(pushed).toEqual(["/prepare/dsa/questions/IN-DSA-005"]));
      expect(dsa.startQuestion).toHaveBeenLastCalledWith("IN-DSA-005", expect.objectContaining({ decision: "link", rowId: "row-9", mockSessionId: "session-1" }));
   });

   it("reads the paid-plan refusal on the question start without losing the round", async () => {
      const dsa = dsaRepo(new DsaReadError("the server answered 402", { status: 402 }));
      render(<MockBeginRound mock={mock()} round={round()} repository={repository({ kind: "dsa_bank_question", id: "IN-DSA-005" })} dsa={dsa} onActivated={() => {}} />);
      fireEvent.click(screen.getByRole("button", { name: "Begin the round" }));
      await screen.findByText(/needs the paid plan/);
      expect(screen.queryByText(/Nothing was started/)).toBeNull();
   });

   it("says honestly when the round's question is not assigned yet", async () => {
      render(<MockBeginRound mock={mock()} round={round()} repository={repository(null)} dsa={dsaRepo(CREATED)} onActivated={() => {}} />);
      fireEvent.click(screen.getByRole("button", { name: "Begin the round" }));
      await screen.findByText(/not assigned yet/);
   });

   it("activates a behavioral round through the practice-session create with the wrapper id", async () => {
      pushed.length = 0;
      const client = behavioralClient({ status: "ok", data: { id: "ps-7" } });
      render(<MockBeginRound mock={mock()} round={round({ category: "behavioral" })} repository={repository({ kind: "behavioral_question", content_id: "c1", question_id: "q1" })} behavioral={client} onActivated={() => {}} />);
      fireEvent.click(screen.getByRole("button", { name: "Begin the round" }));
      await waitFor(() => expect(pushed).toEqual(["/prepare/behavioral?practice_session=ps-7"]));
      expect(client.createPracticeSession).toHaveBeenCalledWith(expect.objectContaining({ preparation_mock_session_id: "session-1" }));
   });


   it("never fires a second start while one is in the air", async () => {
      let resolve: (value: unknown) => void = () => {};
      const dsa = {
         startQuestion: vi.fn(() => new Promise((inside) => (resolve = inside))),
      } as unknown as DsaRepository;
      render(<MockBeginRound mock={mock()} round={round()} repository={repository({ kind: "dsa_bank_question", id: "IN-DSA-005" })} dsa={dsa} onActivated={() => {}} />);
      const button = screen.getByRole("button", { name: "Begin the round" });
      fireEvent.click(button);
      fireEvent.click(button);
      await waitFor(() => expect(dsa.startQuestion).toHaveBeenCalledTimes(1));
      resolve(CREATED);
   });

   it("reads the behavioral paid-plan refusal from the 402 entitlement shape", async () => {
      const client = behavioralClient({ status: "entitlement", code: "subscription_required" });
      render(<MockBeginRound mock={mock()} round={round({ category: "behavioral" })} repository={repository({ kind: "behavioral_question", content_id: "c1", question_id: "q1" })} behavioral={client} onActivated={() => {}} />);
      fireEvent.click(screen.getByRole("button", { name: "Begin the round" }));
      await screen.findByText(/needs the paid plan/);
   });

   it("never claims nothing was started when the answer is lost: the mock is re-read and the outcome reads unconfirmed", async () => {
      const client = behavioralClient({ status: "unavailable", cause: "transport" });
      const repo = repository({ kind: "behavioral_question", content_id: "c1", question_id: "q1" });
      render(<MockBeginRound mock={mock()} round={round({ category: "behavioral" })} repository={repo} behavioral={client} onActivated={() => {}} />);
      fireEvent.click(screen.getByRole("button", { name: "Begin the round" }));
      await screen.findByText(/could not confirm whether the round began/);
      expect(repo.readMixedMock).toHaveBeenCalled();
      expect(screen.queryByText(/Nothing was started/)).toBeNull();
   });

   it("reads the round as begun when the re-read finds it active after a lost answer", async () => {
      const client = behavioralClient({ status: "unavailable", cause: "timeout" });
      const begun = mock();
      begun.rounds = [{ ...round({ state: "active" }), position: 1 }];
      const repo = repository({ kind: "behavioral_question", content_id: "c1", question_id: "q1" }, begun);
      render(<MockBeginRound mock={mock()} round={round({ category: "behavioral" })} repository={repo} behavioral={client} onActivated={() => {}} />);
      fireEvent.click(screen.getByRole("button", { name: "Begin the round" }));
      await screen.findByText(/reads in progress — it began/);
   });

   it("never claims nothing was started on a lost coding answer either", async () => {
      const dsa = dsaRepo(new DsaReadError("the request did not reach the server"));
      render(<MockBeginRound mock={mock()} round={round()} repository={repository({ kind: "dsa_bank_question", id: "IN-DSA-005" })} dsa={dsa} onActivated={() => {}} />);
      fireEvent.click(screen.getByRole("button", { name: "Begin the round" }));
      await screen.findByText(/could not confirm whether the round began/);
   });

   it("offers the design begin for an ml_system_design round and reads its capability for the reference", async () => {
      const { session, client } = practiceSessionDouble({ status: "ok", data: { practice_ready: true, seniorities: ["mid"] } });
      render(
         <MockBeginRound
            mock={mock()}
            round={round({ category: "ml_system_design" })}
            repository={repository({ kind: "catalog_item", id: "problem.harness-ml" })}
            practiceSession={session}
            onActivated={() => {}}
         />,
      );
      fireEvent.click(screen.getByRole("button", { name: "Begin the round" }));
      await waitFor(() => expect(client.capability).toHaveBeenCalledWith("problem.harness-ml", expect.anything()));
   });
});
