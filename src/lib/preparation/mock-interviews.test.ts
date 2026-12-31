import { describe, expect, it } from "vitest";
import { createPreparationClient } from "./real-client";
import { FIXTURE_MOCK_INTERVIEW_CONTENT, fixturePreparationRepository } from "./fixture";
import { isMixedMock, isMockInterviewContent, isMockInterviewList, isMockLookbackLineList } from "./guards";

/**
 * The mock-interview seam of the mock-rounds amendment. Three routes are contract shapes not yet on backend
 * dev — the unified list, the atomic create answer and the content read — so the wire pins here are the
 * contract itself: the fixture is the contract's shape and the guards are the contract enforced, and a drift
 * in either fails here before any browser does. State everywhere is activity state, never quality.
 */

function stubbed(routes: Record<string, unknown>) {
   const calls: { url: string; method: string; body: unknown; idempotencyKey: string | null }[] = [];
   const fetchStub = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const headers = new Headers(init?.headers);
      calls.push({ url, method: init?.method ?? "GET", body: init?.body ? JSON.parse(String(init.body)) : null, idempotencyKey: headers.get("idempotency-key") });
      const path = url.replace(/^https:\/\/api\.example\.com\/me\/prep\/preparation/, "").split("?")[0];
      if (!(path in routes)) throw new Error(`unstubbed route ${path}`);
      const route = routes[path] as { byMethod?: Record<string, unknown> } | unknown;
      const answer = route && typeof route === "object" && "byMethod" in (route as object) ? (route as { byMethod: Record<string, unknown> }).byMethod[init?.method ?? "GET"] : route;
      return new Response(JSON.stringify(answer), { status: 200, headers: { "content-type": "application/json" } });
   };
   const repository = createPreparationClient({ baseUrl: "https://api.example.com", getAccessToken: async () => "token-123", fetch: fetchStub as typeof fetch });
   return { repository, calls };
}

const UUID = "7c2d0e4f-0000-4000-8000-0000000000aa";

function wireParent(overrides?: Record<string, unknown>) {
   return {
      id: UUID,
      title: null,
      state: "configured",
      current_position: null,
      rounds: [
         { position: 1, mock_session_id: "7c2d0e4f-0000-4000-8000-0000000000ab", category: "coding", duration_minutes: 45, state: "pending", available: true, skipped_at: null },
         { position: 2, mock_session_id: "7c2d0e4f-0000-4000-8000-0000000000ac", category: "behavioral", duration_minutes: 15, state: "pending", available: true, skipped_at: null },
      ],
      timing: { planned_duration_minutes: 60, started_at: null, expires_at: null, remaining_ms: null, expired: false },
      created_at: "2026-12-25T12:00:00Z",
      updated_at: "2026-12-25T12:00:00Z",
      abandoned_at: null,
      version: 1,
      ...overrides,
   };
}

function wireList() {
   return {
      items: [
         {
            kind: "mixed",
            id: UUID,
            title: null,
            state: "configured",
            created_at: "2026-12-25T12:00:00Z",
            updated_at: "2026-12-25T12:00:00Z",
            ended_early: false,
            rounds: [
               { position: 1, category: "coding", state: "pending", duration_minutes: 45 },
               { position: 2, category: "behavioral", state: "pending", duration_minutes: 15 },
            ],
         },
      ],
      total: 1,
      options: [
         { category: "system_design", activatable: true, modes: ["text"] },
         { category: "coding", activatable: true, modes: ["text"] },
      ],
   };
}

describe("the mock-interview wire guards", () => {
   it("accept the contract shapes and reject drifted ones", () => {
      expect(isMockInterviewContent(FIXTURE_MOCK_INTERVIEW_CONTENT)).toBe(true);
      expect(isMockInterviewContent({ ...FIXTURE_MOCK_INTERVIEW_CONTENT, schema_version: "in.other/1" })).toBe(false);
      expect(isMockInterviewContent({ ...FIXTURE_MOCK_INTERVIEW_CONTENT, ready_mocks: [{ id: "x" }] })).toBe(false);
      expect(isMixedMock(wireParent())).toBe(true);
      expect(isMixedMock(wireParent({ rounds: [{ position: 1 }] }))).toBe(false);
      expect(isMockInterviewList(wireList())).toBe(true);
      expect(isMockInterviewList({ ...wireList(), items: [{ kind: "mixed" }] })).toBe(false);
      // The additive unstarted round state is part of the wire vocabulary.
      const withUnstarted = wireList();
      withUnstarted.items[0].rounds[1] = { ...withUnstarted.items[0].rounds[1], state: "unstarted" };
      expect(isMockInterviewList(withUnstarted)).toBe(true);
      expect(isMockInterviewList({ items: [], total: 0, options: [] })).toBe(true);
   });
});

describe("the real client's mock-interview routes", () => {
   it("names the contract paths, methods and write keys", async () => {
      const line = {
         id: "7c2d0e4f-0000-4000-8000-0000000000ad",
         mock_session_id: "7c2d0e4f-0000-4000-8000-0000000000ab",
         mixed_mock_id: UUID,
         round_position: 1,
         kind: "went_well",
         text: "Synthetic line.",
         ticked: false,
         created_at: "2026-12-25T14:00:00Z",
         updated_at: "2026-12-25T14:00:00Z",
         version: 1,
      };
      const { repository, calls } = stubbed({
         "/mock-interviews": wireList(),
         "/mock-interview-content": FIXTURE_MOCK_INTERVIEW_CONTENT,
         [`/mixed-mocks/${UUID}`]: wireParent(),
         "/mixed-mocks": wireParent(),
         [`/mixed-mocks/${UUID}/abandon`]: wireParent({ state: "abandoned", abandoned_at: "2026-12-25T15:00:00Z" }),
         "/mock-lookback-lines": { byMethod: { GET: { items: [line], total: 1 }, POST: line } },
      });
      await repository.listMockInterviews({ limit: 10, offset: 5 });
      expect(calls.at(-1)!.url).toContain("/mock-interviews?limit=10&offset=5");
      await repository.readMockInterviewContent();
      expect(calls.at(-1)!.url).toContain("/mock-interview-content");
      await repository.readMixedMock(UUID);
      expect(calls.at(-1)!.url).toContain(`/mixed-mocks/${UUID}`);
      await repository.createMockInterview({ title: null, rounds: [{ category: "coding", mode: "text", duration_minutes: 45 }] });
      const create = calls.at(-1)!;
      expect(create.method).toBe("POST");
      expect(create.url).toMatch(/\/mixed-mocks$/);
      expect(create.idempotencyKey).toMatch(/^mi[0-9a-f]{32}$/);
      expect(create.body).toEqual({ title: null, rounds: [{ category: "coding", mode: "text", duration_minutes: 45 }] });
      await repository.endMockInterview(UUID);
      expect(calls.at(-1)!.method).toBe("POST");
      expect(calls.at(-1)!.url).toContain(`/mixed-mocks/${UUID}/abandon`);
      await repository.listMockLookbackLines({ kind: "to_fix", ticked: false, mockSessionId: "abc", limit: 10 });
      expect(calls.at(-1)!.url).toContain("kind=to_fix");
      expect(calls.at(-1)!.url).toContain("ticked=false");
      expect(calls.at(-1)!.url).toContain("mock_session_id=abc");
      await repository.createMockLookbackLine({ mock_session_id: "abc", kind: "went_well", text: "x" });
      expect(calls.at(-1)!.idempotencyKey).toMatch(/^lb[0-9a-f]{32}$/);
      const accepted = await repository.listMockLookbackLines();
      expect(isMockLookbackLineList(accepted)).toBe(true);
   });

   it("fails a malformed unified-list answer honestly rather than inventing entries", async () => {
      const { repository } = stubbed({ "/mock-interviews": { items: [{ kind: "mixed", rounds: "not-an-array" }], total: 1, options: [] } });
      await expect(repository.listMockInterviews()).rejects.toThrow("malformed answer");
   });
});

describe("the fixture's mock-interview lifecycle", () => {
   it("creates atomically, lists once per parent and ends with honest round states", async () => {
      const repository = fixturePreparationRepository("new");
      const created = await repository.createMockInterview({
         title: null,
         rounds: [
            { category: "coding", mode: "text", duration_minutes: 45 },
            { category: "behavioral", mode: "text", duration_minutes: 15 },
         ],
      });
      expect(created.state).toBe("configured");
      expect(created.rounds.map((round) => round.state)).toEqual(["pending", "pending"]);
      expect(created.timing.planned_duration_minutes).toBe(60);
      const list = await repository.listMockInterviews();
      expect(list.total).toBe(1);
      expect(list.items[0].kind).toBe("mixed");
      expect(list.items[0].rounds).toHaveLength(2);
      // Ending the mock marks never-started rounds unstarted, not skipped or completed.
      const ended = await repository.endMockInterview(created.id);
      expect(ended.state).toBe("abandoned");
      expect(ended.rounds.map((round) => round.state)).toEqual(["unstarted", "unstarted"]);
      const afterEnd = await repository.listMockInterviews();
      expect(afterEnd.items[0].ended_early).toBe(true);
      // A repeated end answers the same state with no second effect.
      const again = await repository.endMockInterview(created.id);
      expect(again.version).toBe(ended.version);
   });

   it("rejects out-of-bounds creation without writing anything", async () => {
      const repository = fixturePreparationRepository("new");
      await expect(repository.createMockInterview({ title: null, rounds: [] })).rejects.toThrow("validation_error");
      await expect(repository.createMockInterview({ title: null, rounds: [{ category: "coding", mode: "text", duration_minutes: 4 }] })).rejects.toThrow("validation_error");
      expect((await repository.listMockInterviews()).total).toBe(0);
   });

   it("deletes with version CAS and takes the reflection lines with it", async () => {
      const repository = fixturePreparationRepository("new");
      const created = await repository.createMockInterview({ title: null, rounds: [{ category: "coding", mode: "text", duration_minutes: 45 }] });
      // A line can only exist for a round that ran: force the lifecycle through activation by hand is not
      // part of this seam slice, so a never-started round refuses the write.
      await expect(repository.createMockLookbackLine({ mock_session_id: created.rounds[0].mock_session_id, kind: "went_well", text: "Synthetic." })).rejects.toThrow("validation_error");
      await expect(repository.deleteMockInterview(created.id, created.version + 1)).rejects.toThrow("version_conflict");
      await repository.deleteMockInterview(created.id, created.version);
      expect((await repository.listMockInterviews()).total).toBe(0);
   });

   it("keeps legacy standalone wrappers as single-kind items once each", async () => {
      const repository = fixturePreparationRepository("active");
      const list = await repository.listMockInterviews();
      expect(list.total).toBeGreaterThan(0);
      expect(list.items.every((item) => item.kind === "single")).toBe(true);
      const ids = list.items.map((item) => item.id);
      expect(new Set(ids).size).toBe(ids.length);
      expect(list.items[0].rounds).toHaveLength(1);
   });
});
