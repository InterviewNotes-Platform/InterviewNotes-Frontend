import { describe, expect, it } from "vitest";
import { createPreparationClient, PreparationReadError } from "./real-client";
import {
   FIXTURE_EXTERNAL_LIST,
   FIXTURE_GOALS,
   FIXTURE_MISTAKE_LIST,
   FIXTURE_MOCK_LIST,
   FIXTURE_NEXT_PROBLEMS,
   FIXTURE_PLAN,
   FIXTURE_PROFILE,
   FIXTURE_PROGRESS,
   FIXTURE_RECENT,
   FIXTURE_REVISION_SCHEDULE,
   FIXTURE_SKILL_EVIDENCE,
} from "./fixture";

/**
 * The fixture is the contract's own shape and the real client's validators are the contract enforced —
 * a fixture answer a validator rejects means one of the two drifted, and this pin fails before any browser
 * does. Round-trips go through a fetch stub answering the fixture JSON, so the wire path (query strings,
 * the authorization header, the response envelope) is pinned with the shapes.
 */

function stubbed(routes: Record<string, unknown>) {
   const calls: { url: string; authorization: string | null }[] = [];
   const fetchStub = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const headers = new Headers(init?.headers);
      calls.push({ url, authorization: headers.get("authorization") });
      const path = url.replace(/^https:\/\/api\.example\.com\/me\/prep\/preparation/, "").split("?")[0];
      if (!(path in routes)) throw new Error(`unstubbed route ${path}`);
      return new Response(JSON.stringify(routes[path]), { status: 200, headers: { "content-type": "application/json" } });
   };
   const repository = createPreparationClient({
      baseUrl: "https://api.example.com",
      getAccessToken: async () => "token-123",
      fetch: fetchStub as typeof fetch,
   });
   return { repository, calls };
}

const ALL_ROUTES: Record<string, unknown> = {
   "/profile": FIXTURE_PROFILE,
   "/progress/goals": FIXTURE_GOALS,
   "/progress": FIXTURE_PROGRESS,
   "/recommendations/next-problems": FIXTURE_NEXT_PROBLEMS,
   "/plan": FIXTURE_PLAN,
   "/recent-resources": FIXTURE_RECENT,
   "/mistakes": FIXTURE_MISTAKE_LIST,
   "/revision-schedule": FIXTURE_REVISION_SCHEDULE,
   "/external-coding/problems": FIXTURE_EXTERNAL_LIST,
   "/mock-sessions": FIXTURE_MOCK_LIST,
   "/progress/skill-evidence": FIXTURE_SKILL_EVIDENCE,
};

describe("the real preparation client", () => {
   it("accepts every contract-shaped fixture answer through its strict validators", async () => {
      const { repository } = stubbed(ALL_ROUTES);
      expect(await repository.readProfile()).toEqual(FIXTURE_PROFILE);
      expect(await repository.readGoalProgress()).toEqual(FIXTURE_GOALS);
      expect(await repository.readProgress()).toEqual(FIXTURE_PROGRESS);
      expect(await repository.readNextProblems()).toEqual(FIXTURE_NEXT_PROBLEMS);
      expect(await repository.readPlan()).toEqual(FIXTURE_PLAN);
      expect(await repository.readRecentResources()).toEqual(FIXTURE_RECENT);
      expect(await repository.listMistakes()).toEqual(FIXTURE_MISTAKE_LIST);
      expect(await repository.readRevisionSchedule()).toEqual(FIXTURE_REVISION_SCHEDULE);
      expect(await repository.listExternalProblems()).toEqual(FIXTURE_EXTERNAL_LIST);
      expect(await repository.listMockSessions()).toEqual(FIXTURE_MOCK_LIST);
      expect(await repository.readSkillEvidence()).toEqual(FIXTURE_SKILL_EVIDENCE);
   });


   it("posts a resource view with the contract body and an idempotency key in the backend's rule", async () => {
      const out = {
         resource: { kind: "external_coding_problem", id: "row-synthetic", schema_version: "in.prep-resource/1" },
         surface: "dsa-question",
         display_label: "Synthetic question title",
         first_viewed_at: "2026-12-25T12:00:00Z",
         last_viewed_at: "2026-12-25T12:00:00Z",
         version: 1,
      };
      const seen: { url: string; body: unknown; idempotencyKey: string | null }[] = [];
      const fetchStub = async (input: RequestInfo | URL, init?: RequestInit) => {
         const headers = new Headers(init?.headers);
         seen.push({ url: String(input), body: JSON.parse(String(init?.body ?? "{}")), idempotencyKey: headers.get("idempotency-key") });
         return new Response(JSON.stringify(out), { status: 201, headers: { "content-type": "application/json" } });
      };
      const repository = createPreparationClient({ baseUrl: "https://api.example.com", getAccessToken: async () => "token", fetch: fetchStub as typeof fetch });
      const input = {
         resource: { kind: "external_coding_problem" as const, id: "row-synthetic", schema_version: "in.prep-resource/1" as const },
         surface: "dsa-question",
         display_label: "Synthetic question title",
      };
      expect(await repository.recordResourceView(input)).toEqual(out);
      expect(seen.length).toBe(1);
      expect(seen[0].url).toBe("https://api.example.com/me/prep/preparation/resource-views");
      expect(seen[0].body).toEqual(input);
      expect(seen[0].idempotencyKey).toMatch(/^[A-Za-z0-9_-]{16,64}$/);
      /* A caller-supplied key wins, so every retry of one user action replays the same write. */
      await repository.recordResourceView(input, { idempotencyKey: "rv-explicit-test-key" });
      expect(seen[1].idempotencyKey).toBe("rv-explicit-test-key");
   });

   it("keeps a contract error code on a failed read so feature-off is not empty evidence", async () => {
      const fetchStub = async () => new Response(JSON.stringify({ detail: "preparation_feature_disabled", code: "preparation_feature_disabled" }), { status: 403, headers: { "content-type": "application/json" } });
      const repository = createPreparationClient({ baseUrl: "https://api.example.com", getAccessToken: async () => "token", fetch: fetchStub as typeof fetch });
      await expect(repository.readSkillEvidence()).rejects.toMatchObject({ code: "preparation_feature_disabled" });
   });

   it("sends the bearer token per request and the read options as the contract's query parameters", async () => {
      const { repository, calls } = stubbed(ALL_ROUTES);
      await repository.readPlan({ startDate: "2026-12-20", days: 3 });
      const plan = calls.at(-1)!;
      expect(plan.authorization).toBe("Bearer token-123");
      expect(plan.url).toContain("start_date=2026-12-20");
      expect(plan.url).toContain("days=3");
      await repository.listMistakes({ status: "active", limit: 10, offset: 20 });
      const mistakes = calls.at(-1)!;
      expect(mistakes.url).toContain("status=active");
      expect(mistakes.url).toContain("limit=10");
      expect(mistakes.url).toContain("offset=20");
      await repository.readNextProblems({ limit: 5, category: "ml_system_design", date: "2026-12-21" });
      const next = calls.at(-1)!;
      expect(next.url).toContain("limit=5");
      expect(next.url).toContain("category=ml_system_design");
      expect(next.url).toContain("date=2026-12-21");
   });

   it("fails the read, never guesses, when the answer is not the contract shape", async () => {
      const malformed = { ...ALL_ROUTES, "/profile": { ...FIXTURE_PROFILE, version: "three" } };
      const { repository } = stubbed(malformed);
      await expect(repository.readProfile()).rejects.toBeInstanceOf(PreparationReadError);
   });

   it("accepts the contract flashcard shapes: the deck envelope, the flat due rows, and the pagination", async () => {
      const card = {
         card_id: "synthetic-queue-part",
         kind: "why_part_exists",
         front: "Why does the queue exist?",
         back: "It absorbs the burst.",
         source: { section_id: "synthetic-parts", paragraph_index: 2, paragraph_sha256: "abc123" },
         state: { step: 2, due_on: "2026-12-24", version: 1 },
      };
      const routes = {
         "/flashcards/items/lesson.synthetic": {
            schema_version: "in.prep-flashcard-deck/1",
            item_id: "lesson.synthetic",
            total: 1,
            locked_card_count: 0,
            items: [card],
         },
         "/flashcards/due": {
            schema_version: "in.prep-flashcard-due/1",
            items: [{ item_id: "lesson.synthetic", ...card, step: 2, due_on: "2026-12-24", version: 1 }],
            total: 1,
         },
      };
      const { repository } = stubbed(routes);
      const deck = await repository.readFlashcardDeck("lesson.synthetic");
      expect(deck.schema_version).toBe("in.prep-flashcard-deck/1");
      expect(deck.items[0].card_id).toBe("synthetic-queue-part");
      expect(deck.items[0].source.paragraph_sha256).toBe("abc123");
      const due = await repository.readFlashcardsDue();
      expect(due.schema_version).toBe("in.prep-flashcard-due/1");
      expect(due.items[0].step).toBe(2);
   });

   it("the due read pages until every due card is covered, using total as the count", async () => {
      const row = (index: number) => ({
         item_id: "lesson.synthetic",
         card_id: `card-${index}`,
         kind: "why_part_exists",
         front: "front",
         back: "back",
         source: { section_id: null, paragraph_index: 0, paragraph_sha256: "x" },
         step: 1,
         due_on: "2026-12-24",
         version: 1,
      });
      // 101 due cards against the 100-per-page cap: the read must come back for the second page.
      const first = { schema_version: "in.prep-flashcard-due/1", items: Array.from({ length: 100 }, (_, index) => row(index)), total: 101 };
      const last = { schema_version: "in.prep-flashcard-due/1", items: [row(100)], total: 101 };
      const calls: string[] = [];
      const fetchStub = async (input: RequestInfo | URL) => {
         const url = String(input);
         calls.push(url);
         const offset = Number(new URL(url).searchParams.get("offset") ?? "0");
         const body = offset === 0 ? first : last;
         return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
      };
      const repository = createPreparationClient({ baseUrl: "https://api.example.com", getAccessToken: async () => "token", fetch: fetchStub as typeof fetch });
      const due = await repository.readFlashcardsDue();
      expect(due.total).toBe(101);
      expect(due.items).toHaveLength(101);
      expect(calls).toHaveLength(2);
      expect(calls[1]).toContain("offset=100");
   });

   it("writes goal patches with their version and validates the profile answer", async () => {
      const seen: { method?: string; body: string; key: string | null }[] = [];
      const fetchStub = async (_input: RequestInfo | URL, init?: RequestInit) => {
         seen.push({ method: init?.method, body: String(init?.body), key: new Headers(init?.headers).get("idempotency-key") });
         return new Response(JSON.stringify(FIXTURE_PROFILE), { status: 200, headers: { "content-type": "application/json" } });
      };
      const repository = createPreparationClient({ baseUrl: "https://api.example.com", getAccessToken: async () => "token", fetch: fetchStub as typeof fetch });
      await expect(repository.updateProfile({ daily_goal_items: 4, weekly_goal_items: null, version: 3 })).resolves.toEqual(FIXTURE_PROFILE);
      expect(seen[0].method).toBe("PATCH");
      expect(JSON.parse(seen[0].body)).toEqual({ daily_goal_items: 4, weekly_goal_items: null, version: 3 });
      expect(seen[0].key).toBeNull();
   });

   it("writes mistakes and revision completions with valid idempotency keys and strict answer validation", async () => {
      const seen: { path: string; key: string | null; body: string }[] = [];
      const mistake = FIXTURE_MISTAKE_LIST.items[0];
      const completion = {
         id: "8a1b2c3d-0000-4000-8000-000000000001",
         mistake_id: mistake.id,
         outcome: "successful",
         confidence: 5,
         completed_at: "2026-12-25T12:00:00Z",
         interval_days: 7,
         next_revision_due_at: "2027-01-01T09:00:00Z",
         mistake_version: 4,
      };
      const fetchStub = async (input: RequestInfo | URL, init?: RequestInit) => {
         const path = String(input).replace(/^https:\/\/api\.example\.com\/me\/prep\/preparation/, "");
         seen.push({ path, key: new Headers(init?.headers).get("idempotency-key"), body: String(init?.body) });
         const body = path === "/mistakes" ? mistake : completion;
         return new Response(JSON.stringify(body), { status: 201, headers: { "content-type": "application/json" } });
      };
      const repository = createPreparationClient({ baseUrl: "https://api.example.com", getAccessToken: async () => "token", fetch: fetchStub as typeof fetch });
      await repository.createMistake({ title: "Synthetic mistake", detail: "", topic_keys: ["caching"], source_kind: "manual", status: "active" }, { idempotencyKey: "mc0123456789abcdef" });
      await repository.completeRevision(mistake.id, { outcome: "successful", confidence: 5 }, { idempotencyKey: "rc0123456789abcdef" });
      expect(seen[0].path).toBe("/mistakes");
      expect(seen[0].key).toBe("mc0123456789abcdef");
      expect(JSON.parse(seen[0].body).title).toBe("Synthetic mistake");
      expect(seen[1].path).toBe(`/mistakes/${mistake.id}/revision-completions`);
      expect(seen[1].key).toBe("rc0123456789abcdef");
      expect(JSON.parse(seen[1].body)).toEqual({ outcome: "successful", confidence: 5 });
   });

   it("reads one mistake and deletes it with the version query, escaping its id", async () => {
      const seen: { method?: string; url: string }[] = [];
      const mistake = FIXTURE_MISTAKE_LIST.items[0];
      const fetchStub = async (input: RequestInfo | URL, init?: RequestInit) => {
         seen.push({ method: init?.method, url: String(input) });
         if (init?.method === "DELETE") return new Response(null, { status: 204 });
         return new Response(JSON.stringify(mistake), { status: 200, headers: { "content-type": "application/json" } });
      };
      const repository = createPreparationClient({ baseUrl: "https://api.example.com", getAccessToken: async () => "token", fetch: fetchStub as typeof fetch });
      await expect(repository.readMistake("mistake/one")).resolves.toEqual(mistake);
      await expect(repository.deleteMistake("mistake/one", 7)).resolves.toBeUndefined();
      expect(seen[0].method).toBeUndefined();
      expect(seen[0].url).toContain("/mistakes/mistake%2Fone");
      expect(seen[1].method).toBe("DELETE");
      expect(seen[1].url).toContain("/mistakes/mistake%2Fone?version=7");
   });

   it("carries the contract error code on a failed write", async () => {
      const fetchStub = async () => new Response(JSON.stringify({ code: "idempotency_conflict" }), { status: 409, headers: { "content-type": "application/json" } });
      const repository = createPreparationClient({ baseUrl: "https://api.example.com", getAccessToken: async () => "token", fetch: fetchStub as typeof fetch });
      await expect(repository.createMistake({ title: "Synthetic mistake", detail: "", topic_keys: [], source_kind: "manual", status: "active" })).rejects.toMatchObject({ conflict: true, code: "idempotency_conflict" });
   });


   it("reads, creates and patches confidence with exact filters, bodies and keys", async () => {
      const row = {
         id: "6a1b2c3d-0000-4000-8000-000000000001",
         topic_key: null,
         resource: { kind: "catalog_item", id: "problem.synthetic", schema_version: "in.prep-resource/1" } as const,
         level: 3,
         provenance: "manual",
         note: null,
         created_at: "2026-12-25T10:00:00Z",
         updated_at: "2026-12-25T10:00:00Z",
         version: 4,
      };
      const seen: { method?: string; url: string; body: string; key: string | null }[] = [];
      const fetchStub = async (input: RequestInfo | URL, init?: RequestInit) => {
         seen.push({ method: init?.method, url: String(input), body: String(init?.body), key: new Headers(init?.headers).get("idempotency-key") });
         const body = init?.method ? row : { items: [row], total: 1 };
         return new Response(JSON.stringify(body), { status: init?.method === "POST" ? 201 : 200, headers: { "content-type": "application/json" } });
      };
      const repository = createPreparationClient({ baseUrl: "https://api.example.com", getAccessToken: async () => "token", fetch: fetchStub as typeof fetch });
      await repository.listConfidence({ resourceKind: "catalog_item", resourceId: "problem.synthetic", limit: 1 });
      await repository.createConfidence({ resource: row.resource, level: 3 }, { idempotencyKey: "cf0123456789abcdef" });
      await repository.patchConfidence(row.id, { level: 4, version: 4 });
      expect(seen[0].url).toContain("/confidence?");
      expect(seen[0].url).toContain("resource_kind=catalog_item");
      expect(seen[0].url).toContain("resource_id=problem.synthetic");
      expect(seen[0].url).toContain("limit=1");
      expect(seen[1].method).toBe("POST");
      expect(seen[1].key).toBe("cf0123456789abcdef");
      expect(JSON.parse(seen[1].body)).toEqual({ resource: row.resource, level: 3 });
      expect(seen[2].method).toBe("PATCH");
      expect(seen[2].url).toContain(`/confidence/${row.id}`);
      expect(JSON.parse(seen[2].body)).toEqual({ level: 4, version: 4 });
   });

   it("reads, puts and deletes mistake drafts with escaped keys and CAS versions", async () => {
      const draft = {
         draft_key: "mistake:new",
         schema_version: "in.prep-mistake-draft/1",
         payload: { base_version: null, title: "Synthetic" },
         display_metadata: null,
         recovery_metadata: null,
         client_created_at: null,
         client_updated_at: null,
         created_at: "2026-12-25T10:00:00Z",
         updated_at: "2026-12-25T10:00:00Z",
         expires_at: "2027-01-24T10:00:00Z",
         version: 1001,
      };
      const seen: { method?: string; url: string; body: string }[] = [];
      const fetchStub = async (input: RequestInfo | URL, init?: RequestInit) => {
         seen.push({ method: init?.method, url: String(input), body: String(init?.body) });
         if (init?.method === "DELETE") return new Response(null, { status: 204 });
         return new Response(JSON.stringify(draft), { status: init?.method === "PUT" ? 201 : 200, headers: { "content-type": "application/json" } });
      };
      const repository = createPreparationClient({ baseUrl: "https://api.example.com", getAccessToken: async () => "token", fetch: fetchStub as typeof fetch });
      await repository.readDraft("mistake:new");
      await repository.putDraft("mistake:new", { schema_version: "in.prep-mistake-draft/1", payload: { base_version: null, title: "Synthetic" }, version: 0 });
      await repository.deleteDraft("mistake:new", 1001);
      expect(seen[0].url).toContain("/drafts/mistake%3Anew");
      expect(seen[1].method).toBe("PUT");
      expect(JSON.parse(seen[1].body)).toEqual({ schema_version: "in.prep-mistake-draft/1", payload: { base_version: null, title: "Synthetic" }, version: 0 });
      expect(seen[2].method).toBe("DELETE");
      expect(seen[2].url).toContain("/drafts/mistake%3Anew?version=1001");
   });

   it("keeps the HTTP status and validation code on a refused draft write", async () => {
      const fetchStub = async () => new Response(JSON.stringify({ detail: "Check the fields.", code: "validation_error", fields: [{ field: "draft_key", reason: "invalid_format" }] }), { status: 422, headers: { "content-type": "application/json" } });
      const repository = createPreparationClient({ baseUrl: "https://api.example.com", getAccessToken: async () => "token", fetch: fetchStub as typeof fetch });
      await expect(repository.putDraft("mistake:new", { schema_version: "in.prep-mistake-draft/1", payload: { base_version: null }, version: 0 })).rejects.toMatchObject({ status: 422, code: "validation_error", conflict: false });
   });

   it("a 204 counts as saved: the review write has no body and the key matches the contract pattern", async () => {
      const seen: { key: string | null; body: string }[] = [];
      const fetchStub = async (_input: RequestInfo | URL, init?: RequestInit) => {
         seen.push({ key: new Headers(init?.headers).get("idempotency-key"), body: String(init?.body) });
         return new Response(null, { status: 204 });
      };
      const repository = createPreparationClient({ baseUrl: "https://api.example.com", getAccessToken: async () => "token", fetch: fetchStub as typeof fetch });
      await expect(repository.reviewFlashcard("lesson.synthetic", "synthetic-queue-part", "knew_it", 1)).resolves.toBeUndefined();
      expect(seen).toHaveLength(1);
      expect(seen[0].key).toMatch(/^[A-Za-z0-9_-]{16,64}$/);
      const body = JSON.parse(seen[0].body);
      expect(body).toEqual({ outcome: "knew_it", expected_version: 1 });
   });

   it("the idempotency key holds the natural identity: item, card and version all change it", async () => {
      const { flashcardIdempotencyKey } = await import("./real-client");
      const base = flashcardIdempotencyKey("lesson.synthetic", "card", 1);
      expect(flashcardIdempotencyKey("lesson.synthetic", "card", 1)).toBe(base);
      expect(flashcardIdempotencyKey("lesson.synthetic", "card", 2)).not.toBe(base);
      expect(flashcardIdempotencyKey("lesson.other", "card", 1)).not.toBe(base);
      expect(flashcardIdempotencyKey("lesson.synthetic", "other", 1)).not.toBe(base);
      expect(base).toMatch(/^[A-Za-z0-9_-]{16,64}$/);
   });

   it("fails the read when the server answers an error or the learner is signed out", async () => {
      const failing = createPreparationClient({
         baseUrl: "https://api.example.com",
         getAccessToken: async () => "token-123",
         fetch: (async () => new Response("no", { status: 500 })) as typeof fetch,
      });
      await expect(failing.readProfile()).rejects.toBeInstanceOf(PreparationReadError);
      const signedOut = createPreparationClient({
         baseUrl: "https://api.example.com",
         getAccessToken: async () => null,
         fetch: (async () => new Response("{}")) as typeof fetch,
      });
      await expect(signedOut.readProfile()).rejects.toBeInstanceOf(PreparationReadError);
   });

   it("accepts a linked coding round's external_coding_problem link on the mock-session writes", async () => {
      const linked = { ...FIXTURE_MOCK_LIST.items[0], link: { kind: "external_coding_problem", id: "row-synthetic", created_at: "2026-12-21T11:00:00Z", available: true } };
      const fetchStub = async () => new Response(JSON.stringify(linked), { status: 200, headers: { "content-type": "application/json" } });
      const repository = createPreparationClient({ baseUrl: "https://api.example.com", getAccessToken: async () => "token", fetch: fetchStub as typeof fetch });
      expect(await repository.completeMockSession(linked.id)).toEqual(linked);
      expect(await repository.stopMockSession(linked.id)).toEqual(linked);
   });

});
