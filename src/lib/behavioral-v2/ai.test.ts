import { describe, expect, it } from "vitest";
import contract from "./ai-contract-sample.json";
import postback from "./ai-postback-sample.json";
import { aiFailureMessage, createBehavioralAiClient, isCaptureResult, isJdFitResult, isMapResult, isStoryDraft, type ClaimContext } from "./ai";
import { createFakeBehavioralApi } from "./fake";
import { sampleGraph } from "./fixture";

type Exchange = { request: { method: string; path: string; body: Record<string, unknown> }; status: number; body: unknown; cache_control: string };
const success = contract.success as unknown as Record<string, Exchange>;
const errors = contract.errors as unknown as Record<string, Record<string, Exchange>>;

const routeOf = (path: string) => path.split("/").at(-1) as string;
const SAMPLE_BODY: Record<string, unknown> = {
   capture: success.capture.request.body,
   "story-from-claims": success.story_from_claims.request.body,
   "map-competencies": success.map_competencies.request.body,
};
const call = (client: ReturnType<typeof createBehavioralAiClient>, x: Exchange, routeKey?: string) => {
   const route = x.request ? routeOf(x.request.path) : (routeKey as string).replace(/_/g, "-");
   const body = (x.request?.body ?? SAMPLE_BODY[route]) as never;
   return route === "capture" ? client.capture(body) : route === "story-from-claims" ? client.storyFromClaims(body) : client.mapCompetencies(body);
};
const replay = (status: number, body: unknown, seen: RequestInit[] = []) =>
   createBehavioralAiClient({
      baseUrl: "http://api.local/",
      getAccessToken: async () => "t",
      fetch: async (_url, init) => {
         seen.push(init ?? {});
         return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
      },
   });

describe("Behavioral AI client against the backend exchange samples", () => {
   it.each(Object.entries(success))("parses %s exactly and sends no-store without cookies", async (_name, x) => {
      const seen: RequestInit[] = [];
      const result = await call(replay(x.status, x.body, seen), x);
      expect(result).toEqual({ status: "ok", data: (x.body as { result: unknown }).result });
      expect(seen[0]).toMatchObject({ method: "POST", cache: "no-store", credentials: "omit" });
      expect(JSON.parse(seen[0].body as string)).toEqual(x.request.body);
      expect(x.cache_control).toBe("private, no-store");
   });

   it("the in-browser fake answers every success request with the backend fake's exact body", async () => {
      const api = createFakeBehavioralApi();
      const client = createBehavioralAiClient({ baseUrl: "http://fake.local", getAccessToken: async () => "t", fetch: api.fetch });
      for (const x of Object.values(success)) expect(await call(client, x)).toEqual({ status: "ok", data: (x.body as { result: unknown }).result });
   });

   it.each(Object.entries(errors))("maps %s to a typed failure on all three routes", async (name, byRoute) => {
      for (const [routeKey, x] of Object.entries(byRoute)) {
         const result = await call(replay(x.status, x.body), x, routeKey);
         if (x.status === 401) {
            expect(result).toEqual({ status: "unauthenticated" });
            continue;
         }
         expect(result).toMatchObject({ status: "failed", cause: "upstream", code: (x.body as { code: string }).code });
         if (name.startsWith("ai_quota_exhausted")) expect(result).toMatchObject({ info: { window: "day", resetsAt: "2026-12-05T00:00:00Z" } });
         if (name.startsWith("ai_consent_required")) expect(result).toMatchObject({ info: { requiredVersion: "v1" } });
      }
   });

   it("reads the busy wait from Retry-After", async () => {
      const client = createBehavioralAiClient({
         baseUrl: "http://api.local",
         getAccessToken: async () => "t",
         fetch: async () => new Response(JSON.stringify({ detail: "AI is busy", code: "ai_busy" }), { status: 429, headers: { "Retry-After": "30" } }),
      });
      const result = await client.capture({ experience_title: "x", text: "y" });
      expect(result).toMatchObject({ code: "ai_busy", info: { retryAfterSeconds: 30 } });
      expect(aiFailureMessage("ai_busy", "capture", { retryAfterSeconds: 30 })).toMatch(/in about 30 seconds/);
   });

   it("refuses extra keys, the wrong action and a draft citing a fact it was not sent", async () => {
      const capture = (success.capture.body as { result: Record<string, unknown> }).result;
      expect(isCaptureResult({ ...capture, extra: 1 })).toBe(false);
      expect(await replay(200, { action: "story_draft", result: capture }).capture({ experience_title: "x", text: "y" })).toMatchObject({ cause: "malformed" });
      const sent = success.story_from_claims.request.body.claims as ClaimContext[];
      const draft = (success.story_from_claims.body as { result: { claim_ids: string[] } }).result;
      expect(isStoryDraft(draft, sent)).toBe(true);
      expect(isStoryDraft({ ...draft, claim_ids: ["someone-else"] }, sent)).toBe(false);
      expect(isMapResult({ mappings: [{ framework: "general", competency_id: "Not An Id", strength: "primary", rationale: "" }], missing: [] })).toBe(false);
   });

   it("accepts a server attestation only as a bounded string on postable suggestions", () => {
      const claim = { kind: "action", text: "Led the migration.", source_excerpt: "Led the migration." };
      const mapping = { framework: "general", competency_id: "ownership", strength: "primary", rationale: "" };
      expect(isCaptureResult({ claims: [{ ...claim, attestation: "token" }], missing: [] })).toBe(true);
      expect(isCaptureResult({ claims: [{ ...claim, attestation: 1 }], missing: [] })).toBe(false);
      expect(isCaptureResult({ claims: [{ ...claim, attestation: "x".repeat(2049) }], missing: [] })).toBe(false);
      expect(isMapResult({ mappings: [{ ...mapping, attestation: "token" }], missing: [] })).toBe(true);
      expect(isMapResult({ mappings: [{ ...mapping, attestation: null }], missing: [] })).toBe(false);
   });

   it("parses mock debrief exactly and the fake quotes transcripts without storing them", async () => {
      const body = {
         turns: [
            {
               content_id: "lesson.amazon-leadership-principles",
               question_id: "alp-ownership-01",
               prompt_snapshot: "Tell me about a migration you owned.",
               transcript: "When the queue was retired, I owned the migration plan. Checkout latency dropped by 40 percent.",
            },
         ],
      };
      const result = {
         strengths: ["the answer names the situation or context.", "the answer says what you did yourself.", "the answer includes an outcome or measurement."],
         missing: [],
         suggested_claims: [
            { kind: "action", text: "When the queue was retired, I owned the migration plan.", source_excerpt: "When the queue was retired, I owned the migration plan." },
            { kind: "result", text: "Checkout latency dropped by 40 percent.", source_excerpt: "Checkout latency dropped by 40 percent." },
         ],
      };
      const seen: RequestInit[] = [];
      const client = replay(200, { action: "mock_debrief", result }, seen);
      expect(await client.mockDebrief(body)).toEqual({ status: "ok", data: result });
      expect(JSON.parse(seen[0].body as string)).toEqual(body);

      const api = createFakeBehavioralApi();
      const fake = createBehavioralAiClient({ baseUrl: "http://fake.local", getAccessToken: async () => "t", fetch: api.fetch });
      expect(await fake.mockDebrief(body)).toEqual({ status: "ok", data: result });
      expect(JSON.stringify(api.snapshot())).not.toContain("migration plan");
      expect((await fake.mockDebrief({ turns: [] })).status).toBe("failed");
   });

   it("does not treat the word under as an outcome in a mock debrief", async () => {
      const api = createFakeBehavioralApi();
      const fake = createBehavioralAiClient({ baseUrl: "http://fake.local", getAccessToken: async () => "t", fetch: api.fetch });
      const result = await fake.mockDebrief({ turns: [{ prompt_snapshot: "Tell me about pressure.", transcript: "I worked under pressure." }] });
      expect(result.status).toBe("ok");
      if (result.status !== "ok") return;
      expect(result.data.strengths).not.toContain("the answer includes an outcome or measurement.");
      expect(result.data.missing).toContain("say what changed because of the work, and how you know.");
      expect(result.data.suggested_claims[0]).toMatchObject({ kind: "action", text: "I worked under pressure." });
   });

   it("parses pasted-JD fit exactly and the fake derives fit from confirmed coverage only", async () => {
      const body = { text: "This role has ownership of critical production services. You have partnered with cross-functional teams." };
      const result = {
         competencies: [
            {
               competency_id: "ownership",
               excerpt: "This role has ownership of critical production services.",
               status: "thin",
               story_ids: ["sty-sample-migration"],
            },
            {
               competency_id: "collaboration",
               excerpt: "You have partnered with cross-functional teams.",
               status: "gap",
               story_ids: [],
            },
         ],
         missing: [],
      };
      const seen: RequestInit[] = [];
      const client = replay(200, { action: "jd_fit", result }, seen);
      expect(await client.jdFit(body)).toEqual({ status: "ok", data: result });
      expect(seen[0]).toMatchObject({ method: "POST", cache: "no-store", credentials: "omit" });
      expect(JSON.parse(seen[0].body as string)).toEqual(body);

      expect(isJdFitResult(result)).toBe(true);
      expect(isJdFitResult({ ...result, competencies: [{ ...result.competencies[0], status: "score" }] })).toBe(false);
      expect(isJdFitResult({ ...result, extra: true })).toBe(false);

      const api = createFakeBehavioralApi({ initial: sampleGraph() });
      const fake = createBehavioralAiClient({ baseUrl: "http://fake.local", getAccessToken: async () => "t", fetch: api.fetch });
      expect(await fake.jdFit(body)).toEqual({ status: "ok", data: result });
      expect(JSON.stringify(api.snapshot())).not.toContain("critical production services");
   });

   it("does not count a stale or unaccepted story in fake pasted-JD fit", async () => {
      const graph = sampleGraph();
      const api = createFakeBehavioralApi({ initial: graph });
      const client = createBehavioralAiClient({ baseUrl: "http://fake.local", getAccessToken: async () => "t", fetch: api.fetch });
      const body = { text: "This role has ownership of critical production services." };
      const first = await client.jdFit(body);
      expect(first).toMatchObject({ status: "ok", data: { competencies: [{ competency_id: "ownership", status: "thin", story_ids: ["sty-sample-migration"] }] } });

      const writeClient = api.fetch;
      const correction = await writeClient("http://fake.local/me/prep/claims/clm-s1/correct", {
         method: "POST",
         headers: { Authorization: "Bearer t", "Content-Type": "application/json" },
         body: JSON.stringify({ expected_version: 1, text: "I owned the revised cut-over plan." }),
      });
      expect(correction.status).toBe(200);
      const stale = await client.jdFit(body);
      expect(stale).toMatchObject({ status: "ok", data: { competencies: [{ competency_id: "ownership", status: "gap", story_ids: [] }] } });
   });

   it("caps fake pasted-JD story IDs at the contract maximum", async () => {
      const graph = sampleGraph();
      const source = graph.stories.find((story) => story.id === "sty-sample-migration");
      expect(source).toBeDefined();
      if (!source) return;
      for (let i = 1; i <= 11; i += 1) {
         const id = `sty-extra-${i}`;
         graph.stories.push({ ...source, id, title: `Sample: extra ownership story ${i}` });
         graph.story_claims.push(
            { story_id: id, claim_id: "clm-s1", claim_version: 1, position: 0 },
            { story_id: id, claim_id: "clm-s2", claim_version: 1, position: 1 },
         );
         graph.mappings.push({ story_id: id, framework: "general", competency_id: "ownership", strength: "supporting", origin: "user", accepted: true });
      }
      const api = createFakeBehavioralApi({ initial: graph });
      const client = createBehavioralAiClient({ baseUrl: "http://fake.local", getAccessToken: async () => "t", fetch: api.fetch });
      const result = await client.jdFit({ text: "This role has ownership of critical production services." });
      expect(result.status).toBe("ok");
      if (result.status !== "ok") return;
      expect(result.data.competencies[0].status).toBe("covered");
      expect(result.data.competencies[0].story_ids).toHaveLength(10);
   });

   it("keeps late and infinitive job-description requirements visible", async () => {
      const lead = "You will guide important operational workstreams across regional groups ".repeat(5);
      const api = createFakeBehavioralApi({ initial: sampleGraph() });
      const client = createBehavioralAiClient({ baseUrl: "http://fake.local", getAccessToken: async () => "t", fetch: api.fetch });
      const late = await client.jdFit({ text: `${lead}and own the release process.` });
      expect(late.status).toBe("ok");
      if (late.status !== "ok") return;
      expect(late.data.competencies.map((row) => row.competency_id)).toEqual(["ownership"]);
      expect(late.data.competencies[0].excerpt).toContain("own the release");
      expect(late.data.competencies[0].excerpt.length).toBeLessThanOrEqual(200);

      const infinitive = await client.jdFit({ text: "You will own production services and mentor junior engineers." });
      expect(infinitive.status).toBe("ok");
      if (infinitive.status !== "ok") return;
      expect(infinitive.data.competencies.map((row) => row.competency_id)).toEqual(["ownership", "developing-others"]);

      const ending = await client.jdFit({ text: `${"You will guide important operational workstreams across regional groups ".repeat(5)}and are accountable for payroll.` });
      expect(ending.status).toBe("ok");
      if (ending.status !== "ok") return;
      expect(ending.data.competencies[0].excerpt).toMatch(/accountable for payroll\.$/);
   });

   it.each([
      [403, { code: "ai_not_entitled" }, "ai_not_entitled"],
      [403, {}, null],
      [503, { code: "ai_not_entitled" }, null],
      [429, { code: "ai_busy" }, "ai_busy"],
   ])("requires a coded entitlement 403 before presenting an upgrade (HTTP %s)", async (status, payload, code) => {
      const client = replay(status, payload);
      expect(await client.jdFit({ text: "This role owns the rollout." })).toMatchObject({ status: "failed", code });
   });

   it("never sends without a token and never echoes an unknown code", async () => {
      let called = false;
      const client = createBehavioralAiClient({ baseUrl: "http://api.local", getAccessToken: async () => null, fetch: async () => ((called = true), new Response()) });
      expect(await client.capture({ experience_title: "x", text: "y" })).toEqual({ status: "unauthenticated" });
      expect(called).toBe(false);
      expect(aiFailureMessage("secret_internal_code", "map")).not.toMatch(/secret_internal_code/);
      expect(aiFailureMessage("ai_not_entitled", "fit")).toMatch(/needs Premium/);
      expect(aiFailureMessage("ai_not_entitled", "fit")).toMatch(/review plans/i);
      expect(aiFailureMessage("ai_consent_required", "draft")).toMatch(/consent first, so nothing was sent/);
   });
});

describe("Fake post-back matches backend exchange samples", () => {
   const ex = postback.exchanges as unknown as Record<string, { request: Record<string, unknown> | null; status: number; response: unknown }>;
   const setup = async () => {
      const api = createFakeBehavioralApi();
      const send = async (method: string, path: string, body?: unknown) => {
         const r = await api.fetch(`http://fake.local/me/prep${path}`, { method, headers: { Authorization: "Bearer t" }, body: body === undefined ? undefined : JSON.stringify(body) });
         return { status: r.status, body: r.status === 204 ? null : await r.json() };
      };
      const exp = (await send("POST", "/experiences", { kind: "project", title: "Billing ledger migration", started_on: "2024-03" })).body.id as string;
      const story = (await send("POST", "/stories", { title: "Dual writes", framework: "star" })).body.id as string;
      return { send, exp, story };
   };

   it.each(["11_err_confirm_true_on_ai", "12_err_excerpt_on_manual", "13_err_later_level_provenance", "14_err_excerpt_too_long"])("%s", async (name) => {
      const { send, exp } = await setup();
      const r = await send("POST", `/experiences/${exp}/claims`, ex[name].request);
      expect(r.status).toBe(ex[name].status);
      expect(r.body.fields).toEqual((ex[name].response as { fields: unknown }).fields);
   });

   it("saves an ai_capture suggestion verbatim as suggested with its excerpt", async () => {
      const { send, exp } = await setup();
      const r = await send("POST", `/experiences/${exp}/claims`, ex["2_post_back_claim_2"].request);
      const want = ex["2_post_back_claim_2"].response as Record<string, unknown>;
      expect(r.status).toBe(201);
      for (const k of ["kind", "text", "status", "provenance", "source_excerpt", "sensitivity", "confirmed_at", "version"]) expect(r.body[k]).toEqual(want[k]);
   });

   it("mapping suggestion, repeat, accept, user post onto a suggestion, decline", async () => {
      const { send, story } = await setup();
      const path = `/stories/${story}/mappings`;
      const strip = (b: Record<string, unknown>) => ({ framework: b.framework, competency_id: b.competency_id, strength: b.strength, origin: b.origin, accepted: b.accepted });
      for (const [name, method, url] of [
         ["15_mapping_suggested", "POST", path],
         ["16_mapping_suggested_again_unchanged", "POST", path],
         ["17_mapping_accept", "POST", `${path}/general/ownership/accept`],
         ["18_mapping_suggested_other", "POST", path],
         ["19_user_post_accepts_suggestion", "POST", path],
         ["20_mapping_decline_is_delete", "DELETE", `${path}/general/collaboration`],
      ] as const) {
         const r = await send(method, url, ex[name].request ?? undefined);
         expect([name, r.status]).toEqual([name, ex[name].status]);
         if (ex[name].response) expect(strip(r.body)).toEqual(ex[name].response);
      }
   });
});
