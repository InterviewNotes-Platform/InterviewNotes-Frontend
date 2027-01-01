import { describe, expect, it, vi } from "vitest";
import { captureSuggestions, suggestMappings } from "./capture";
import graphOutSample from "./graphout-sample.json";
import { createBehavioralClient } from "./client";
import { coverageOf, deletionImpact, groundingGaps, isGrounded, isStale, prepFacts, readiness } from "./derive";
import { createFakeBehavioralApi } from "./fake";
import { isCheckInState } from "./guards";
import { sampleGraph } from "./fixture";
import { GENERAL_COMPETENCIES, stemOf } from "./competencies";
import type { Graph, ImportBatch, PracticeSession } from "./types";

function setup(initial?: Graph) {
   const api = createFakeBehavioralApi({ initial });
   const fetch = vi.fn(api.fetch);
   const client = createBehavioralClient({ baseUrl: "http://fake.local/", getAccessToken: async () => "t", fetch });
   return { api, client, fetch };
}
const ok = <T,>(r: { status: string; data?: T }): T => {
   expect(r.status).toBe("ok");
   return r.data as T;
};

describe("Behavioral V2 client over the fake", () => {
   it("sends a bearer token to /me/prep paths with no-store and no cookies; never calls the network", async () => {
      const real = vi.spyOn(globalThis, "fetch");
      const { client, fetch } = setup();
      ok(await client.getGraph());
      const [url, init] = fetch.mock.calls[0];
      expect(url).toBe("http://fake.local/me/prep/graph");
      expect(init).toMatchObject({ method: "GET", cache: "no-store", credentials: "omit" });
      expect(new Headers(init?.headers).get("Authorization")).toBe("Bearer t");
      expect(real).not.toHaveBeenCalled();
      real.mockRestore();
   });

   it("sends nothing without a token", async () => {
      const api = createFakeBehavioralApi();
      const fetch = vi.fn(api.fetch);
      const client = createBehavioralClient({ baseUrl: "http://x", getAccessToken: async () => null, fetch });
      expect(await client.getGraph()).toEqual({ status: "unauthenticated" });
      expect(fetch).not.toHaveBeenCalled();
   });

   it("treats a malformed body as unavailable, not success", async () => {
      const client = createBehavioralClient({ baseUrl: "http://x", getAccessToken: async () => "t", fetch: async () => new Response(JSON.stringify({ experiences: "no" }), { status: 200 }) });
      expect(await client.getGraph()).toEqual({ status: "unavailable", cause: "malformed" });
   });

   it("surfaces only an exact ai_not_entitled 403 as entitlement", async () => {
      const entitled = createBehavioralClient({
         baseUrl: "https://api.test",
         getAccessToken: async () => "t",
         fetch: async () => new Response(JSON.stringify({ code: "ai_not_entitled" }), { status: 403, headers: { "Content-Type": "application/json" } }),
      });
      expect(await entitled.listImports()).toEqual({ status: "entitlement", code: "ai_not_entitled" });

      const otherDenial = createBehavioralClient({
         baseUrl: "https://api.test",
         getAccessToken: async () => "t",
         fetch: async () => new Response(JSON.stringify({ code: "entitlement_unreadable" }), { status: 403, headers: { "Content-Type": "application/json" } }),
      });
      expect(await otherDenial.listImports()).toEqual({ status: "unavailable", cause: "upstream" });
   });

   it("surfaces an exact subscription_required 402 as entitlement and an uncoded one as upstream", async () => {
      const refused = createBehavioralClient({
         baseUrl: "https://api.test",
         getAccessToken: async () => "t",
         fetch: async () => new Response(JSON.stringify({ code: "subscription_required" }), { status: 402, headers: { "Content-Type": "application/json" } }),
      });
      expect(await refused.createPracticeSession({ preparation_mock_session_id: "session-1" })).toEqual({ status: "entitlement", code: "subscription_required" });

      const uncoded = createBehavioralClient({
         baseUrl: "https://api.test",
         getAccessToken: async () => "t",
         fetch: async () => new Response(JSON.stringify({ detail: "payment" }), { status: 402, headers: { "Content-Type": "application/json" } }),
      });
      expect(await uncoded.createPracticeSession({})).toEqual({ status: "unavailable", cause: "upstream" });
   });

   it("maps exact coded AI errors on import while keeping uncoded responses as upstream failures", async () => {
      const runWith = (status: number, body: unknown, headers: Record<string, string> = { "Content-Type": "application/json" }) =>
         createBehavioralClient({
            baseUrl: "https://api.test",
            getAccessToken: async () => "t",
            fetch: async () => new Response(body === null ? null : JSON.stringify(body), { status, headers }),
         }).createImport({ experience_id: "exp-1", source: "resume_text", text: "Led payment migration." });

      expect(await runWith(403, { code: "ai_consent_required", required_version: "2026-11-01" })).toEqual({
         status: "ai_error",
         code: "ai_consent_required",
         info: { requiredVersion: "2026-11-01" },
      });
      expect(await runWith(403, { code: "ai_disabled" })).toEqual({ status: "ai_error", code: "ai_disabled" });
      expect(await runWith(413, { code: "ai_input_too_large" })).toEqual({ status: "ai_error", code: "ai_input_too_large" });
      expect(await runWith(429, { code: "ai_quota_exhausted", window: "day" })).toEqual({
         status: "ai_error",
         code: "ai_quota_exhausted",
         info: { window: "day" },
      });
      expect(await runWith(429, { code: "ai_busy", retry_after_seconds: 15 })).toEqual({
         status: "ai_error",
         code: "ai_busy",
         info: { retryAfterSeconds: 15 },
      });
      expect(await runWith(503, { code: "ai_unavailable" })).toEqual({ status: "ai_error", code: "ai_unavailable" });

      expect(await runWith(403, null, {})).toEqual({ status: "unavailable", cause: "upstream" });
      expect(await runWith(429, { code: "rate_limited" })).toEqual({ status: "unavailable", cause: "upstream" });
      expect(await runWith(503, { code: "maintenance" })).toEqual({ status: "unavailable", cause: "upstream" });
   });

   it("accepts a pre-missions API graph as having no company plans", async () => {
      const legacy: Partial<typeof graphOutSample> = structuredClone(graphOutSample);
      delete legacy.missions;
      const story = { ...sampleGraph().stories[0], id: graphOutSample.stories[0].story_id, title: graphOutSample.stories[0].title };
      const fetch = vi.fn(async (input: RequestInfo | URL) => {
         const url = new URL(String(input));
         if (url.pathname === "/me/prep/graph") return new Response(JSON.stringify(legacy), { status: 200, headers: { "Content-Type": "application/json" } });
         if (url.pathname === "/me/prep/stories") return new Response(JSON.stringify({ items: [story], total: 1, limit: 100, offset: 0 }), { status: 200, headers: { "Content-Type": "application/json" } });
         return new Response(null, { status: 404 });
      });
      const client = createBehavioralClient({ baseUrl: "https://api.test", getAccessToken: async () => "t", fetch });

      const graph = ok(await client.getGraph());

      expect(graph.experiences).toHaveLength(graphOutSample.experiences.length);
      expect(graph.missions).toEqual([]);
   });

   it.each(["required", "invalid"] as const)("parses a real 422 attestation %s envelope", async (reason) => {
      const envelope = { code: "validation_error", fields: [{ field: "attestation", reason }] };
      const fetch = vi.fn(async () => new Response(JSON.stringify(envelope), { status: 422, headers: { "Content-Type": "application/json" } }));
      const client = createBehavioralClient({ baseUrl: "https://api.test", getAccessToken: async () => "t", fetch });

      const result = await client.addClaim("exp-1", {
         kind: "action",
         text: "I led the migration.",
         provenance: "ai_capture",
         source_excerpt: "I led the migration.",
         attestation: "token",
      });

      expect(result).toEqual({ status: "invalid", fields: [{ field: "attestation", reason }] });
   });

   it("saves manual facts confirmed unless confirm is false; a client cannot set status", async () => {
      const { client, api } = setup();
      ok(await client.createExperience({ kind: "role", title: "Role", started_on: "2024-01" }));
      const exp = api.snapshot().experiences[0];
      ok(await client.addClaim(exp.id, { kind: "action", text: "I did a thing." }));
      ok(await client.addClaim(exp.id, { kind: "result", text: "It got faster.", confirm: false }));
      const [manual, held] = api.snapshot().claims;
      expect(manual).toMatchObject({ status: "confirmed", provenance: "manual" });
      expect(manual.confirmed_at).not.toBeNull();
      expect(held).toMatchObject({ status: "suggested", provenance: "manual", confirmed_at: null });
      const forced = await client.addClaim(exp.id, { kind: "result", text: "x", ...({ status: "confirmed", provenance: "ai_capture" } as object) });
      expect(forced.status).toBe("invalid");
   });

   it("saves ai_capture facts as suggestions with their excerpt; only /decision confirms them", async () => {
      const { client, api } = setup();
      ok(await client.createExperience({ kind: "role", title: "Role", started_on: "2024-01" }));
      const exp = api.snapshot().experiences[0];
      const quote = "we cut p99 from 900 to 300";
      ok(await client.addClaim(exp.id, { kind: "metric", text: "p99 dropped to 300 ms.", provenance: "ai_capture", source_excerpt: quote }));
      expect(api.snapshot().claims[0]).toMatchObject({ status: "suggested", provenance: "ai_capture", source_excerpt: quote, confirmed_at: null });
      expect((await client.addClaim(exp.id, { kind: "metric", text: "x y", provenance: "ai_capture", confirm: true })).status).toBe("invalid");
      expect((await client.addClaim(exp.id, { kind: "metric", text: "x y", source_excerpt: quote })).status).toBe("invalid");
      expect((await client.addClaim(exp.id, { kind: "metric", text: "x y", provenance: "ai_capture", source_excerpt: "z".repeat(201) })).status).toBe("invalid");
      ok(await client.addClaim(exp.id, { kind: "action", text: "Typed by hand." }));
      expect(api.snapshot().claims[1]).toMatchObject({ status: "confirmed", provenance: "manual", source_excerpt: null });
   });

   it("refuses to undo a confirmation a story pins (422 status/linked)", async () => {
      const { client, api } = setup(sampleGraph());
      ok(await client.decideClaim("clm-s3", { decision: "confirm", expected_version: 1 }));
      ok(await client.setStoryGraph("sty-sample-migration", { experience_ids: ["exp-sample-migration"], claim_ids: ["clm-s1", "clm-s2", "clm-s3"] }));
      const refused = await client.undoClaim("clm-s3", 2);
      expect(refused).toEqual({ status: "invalid", fields: [{ field: "status", reason: "linked" }] });
      ok(await client.setStoryGraph("sty-sample-migration", { experience_ids: ["exp-sample-migration"], claim_ids: ["clm-s1", "clm-s2"] }));
      ok(await client.undoClaim("clm-s3", 2));
      expect(api.snapshot().claims.find((c) => c.id === "clm-s3")?.status).toBe("suggested");
   });

   it("saves a suggested mapping unaccepted and never overwrites an existing one", async () => {
      const { client, api } = setup(sampleGraph());
      const story = "sty-sample-migration";
      ok(await client.addMapping(story, { framework: "amazon_lp", competency_id: "alp-dive-deep", origin: "suggested" }));
      const find = () => api.snapshot().mappings.filter((m) => m.story_id === story && m.competency_id === "alp-dive-deep");
      expect(find()).toEqual([expect.objectContaining({ origin: "suggested", accepted: false })]);
      ok(await client.addMapping(story, { framework: "amazon_lp", competency_id: "alp-dive-deep", strength: "primary", origin: "suggested" }));
      expect(find()).toEqual([expect.objectContaining({ origin: "suggested", accepted: false, strength: "primary" })]);
      ok(await client.acceptMapping(story, "amazon_lp", "alp-dive-deep"));
      expect(find()[0].accepted).toBe(true);
   });

   it("decides only suggestions with expected_version; a stale version conflicts", async () => {
      const { client, api, fetch } = setup(sampleGraph());
      ok(await client.decideClaim("clm-s3", { decision: "confirm", expected_version: 1, text: "Edited text." }));
      expect(JSON.parse(String(fetch.mock.calls.at(-1)?.[1]?.body))).toEqual({ decision: "confirm", expected_version: 1, text: "Edited text." });
      expect(fetch.mock.calls.at(-1)?.[0]).toBe("http://fake.local/me/prep/claims/clm-s3/decision");
      expect(api.snapshot().claims.find((c) => c.id === "clm-s3")).toMatchObject({ status: "confirmed", text: "Edited text.", version: 2 });
      expect(await client.decideClaim("clm-s3", { decision: "reject", expected_version: 1 })).toEqual({ status: "conflict", currentVersion: 2 });
      expect((await client.decideClaim("clm-s3", { decision: "reject", expected_version: 2 })).status).toBe("invalid");
      ok(await client.decideClaim("clm-s4", { decision: "reject", expected_version: 1 }));
      expect(api.snapshot().claims.find((c) => c.id === "clm-s4")).toMatchObject({ status: "rejected", confirmed_at: null });
   });

   it("corrects a confirmed fact and undoes one step by swapping (spec §2 example)", async () => {
      const { client, api } = setup(sampleGraph());
      const text = () => api.snapshot().claims.find((c) => c.id === "clm-s1");
      expect((await client.undoClaim("clm-s1", 1)).status).toBe("invalid");
      const original = text()!.text;
      ok(await client.correctClaim("clm-s1", { expected_version: 1, text: "B" }));
      expect(text()).toMatchObject({ text: "B", version: 2 });
      ok(await client.undoClaim("clm-s1", 2));
      expect(text()).toMatchObject({ text: original, version: 3, status: "confirmed" });
      ok(await client.undoClaim("clm-s1", 3));
      expect(text()).toMatchObject({ text: "B", version: 4 });
      expect((await client.correctClaim("clm-s3", { expected_version: 1, text: "x" })).status).toBe("invalid");
   });

   it("validates experiences", async () => {
      const { client } = setup();
      const r = await client.createExperience({ kind: "role", title: " ", started_on: "2024-13" });
      expect(r).toEqual({ status: "invalid", fields: [{ field: "title", reason: "required" }, { field: "started_on", reason: "invalid_format" }] });
   });

   it("grounds a story only on confirmed facts with a result; a corrected fact makes it stale until reviewed", async () => {
      const { client, fetch } = setup(sampleGraph());
      let g = ok(await client.getGraph());
      expect(isGrounded(g, "sty-sample-migration")).toBe(true);
      expect(isGrounded(g, "sty-sample-vendor")).toBe(false);
      const linked = g.story_claims.filter((l) => l.story_id === "sty-sample-migration").map((l) => l.claim_id);
      ok(await client.correctClaim("clm-s2", { expected_version: 1, text: "p99 dropped to 310 ms." }));
      g = ok(await client.getGraph());
      expect(isStale(g, "sty-sample-migration")).toBe(true);
      expect(coverageOf(g, { framework: "general", id: "ownership" })).toBe("gap");
      ok(await client.setStoryGraph("sty-sample-migration", { experience_ids: ["exp-sample-migration"], claim_ids: [...linked, "clm-s5"] }));
      expect(fetch.mock.calls.at(-1)?.[0]).toBe("http://fake.local/me/prep/stories/sty-sample-migration/graph");
      g = ok(await client.getGraph());
      expect(isStale(g, "sty-sample-migration")).toBe(true);
      expect(await client.setStoryGraph("sty-sample-migration", { experience_ids: [], claim_ids: ["clm-s3"] })).toEqual({
         status: "invalid",
         fields: [{ field: "claim_ids", reason: "not_confirmed" }],
      });
      expect((await client.setStoryGraph("sty-sample-migration", { experience_ids: [], claim_ids: ["clm-nope"] })).status).toBe("notFound");
      ok(await client.reviewStory("sty-sample-migration"));
      expect(isStale(ok(await client.getGraph()), "sty-sample-migration")).toBe(false);
      expect((await client.setStoryGraph("sty-sample-migration", { experience_ids: [], claim_ids: ["clm-s6"] })).status).toBe("invalid");
   });

   it("fake: new IDs skip ones a reloaded graph already holds; history survives a reload and leaves with its experience", async () => {
      const seen: { revisions: unknown[] }[] = [];
      const first = createFakeBehavioralApi({ initial: sampleGraph(), onChange: (_g, revisions) => seen.push({ revisions }) });
      const c1 = createBehavioralClient({ baseUrl: "http://fake.local", getAccessToken: async () => "t", fetch: first.fetch });
      ok(await c1.createExperience({ kind: "role", title: "Role", started_on: "2024-01" }));
      const made = first.snapshot().experiences.find((e) => e.title === "Role")!;
      ok(await c1.correctClaim("clm-s1", { expected_version: 1, text: "B" }));

      const reloaded = createFakeBehavioralApi({ initial: first.snapshot(), initialRevisions: seen.at(-1)!.revisions as never });
      const c2 = createBehavioralClient({ baseUrl: "http://fake.local", getAccessToken: async () => "t", fetch: reloaded.fetch });
      ok(await c2.createExperience({ kind: "role", title: "Role 2", started_on: "2024-02" }));
      expect(new Set(reloaded.snapshot().experiences.map((e) => e.id)).size).toBe(reloaded.snapshot().experiences.length);
      expect(reloaded.snapshot().experiences.find((e) => e.title === "Role 2")?.id).not.toBe(made.id);
      ok(await c2.undoClaim("clm-s1", 2));
      expect(reloaded.snapshot().claims.find((c) => c.id === "clm-s1")?.text).toBe("I owned the cut-over plan and ran the dual-write rollout.");

      ok(await c2.correctClaim("clm-s1", { expected_version: 3, text: "C" }));
      ok(await c2.deleteExperience("exp-sample-migration"));
      const doc = ok(await c2.exportJson()) as unknown as { behavioral_v2: { claim_revisions: { claim_id: string }[] } };
      expect(doc.behavioral_v2.claim_revisions.filter((r) => r.claim_id === "clm-s1")).toEqual([]);
   });

   it("parses the backend GraphOut sample, joins P7 story rows, and derives the same stale/grounded/coverage", async () => {
      const story = { ...sampleGraph().stories[0], id: graphOutSample.stories[0].story_id, title: graphOutSample.stories[0].title };
      const respond = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
      const fetch = vi.fn(async (input: RequestInfo | URL) => {
         const url = new URL(String(input));
         if (url.pathname === "/me/prep/graph") return respond(graphOutSample);
         if (url.pathname === "/me/prep/stories") return respond({ items: [story], total: 1, limit: 100, offset: 0 });
         return new Response(null, { status: 404 });
      });
      const client = createBehavioralClient({ baseUrl: "https://api.test", getAccessToken: async () => "t", fetch });
      const g = ok(await client.getGraph());
      expect(g.claims.map((c) => c.status)).toEqual(["confirmed", "confirmed", "rejected"]);
      expect(g.story_claims.map((l) => [l.claim_version, l.position])).toEqual([[2, 0], [1, 1]]);
      expect(g.story_questions[0]).toMatchObject({ story_id: story.id, question_snapshot: "Tell me about a time you were stuck." });
      const out = graphOutSample.stories[0];
      expect(isStale(g, story.id)).toBe(out.stale);
      expect(isGrounded(g, story.id)).toBe(out.grounded);
      expect(coverageOf(g, { framework: "amazon_lp", id: "alp-ownership" })).toBe(graphOutSample.coverage[0].status);

      expect(groundingGaps(g, story.id)).toEqual([]);

      // The server is the authority: where it disagrees with what the rows would derive, the UI shows the server's answer.
      const disagree = structuredClone(graphOutSample);
      disagree.stories[0].grounded = false;
      disagree.stories[0].stale = false;
      disagree.coverage[0] = { ...disagree.coverage[0], status: "thin", story_ids: [story.id] as never[] };
      fetch.mockImplementationOnce(async () => respond(disagree));
      const d = ok(await client.getGraph());
      expect(isGrounded(d, story.id)).toBe(false);
      expect(isStale(d, story.id)).toBe(false);
      expect(groundingGaps(d, story.id)).toEqual(["Not counted as grounded by the service yet. Reload to check again."]);
      expect(coverageOf(d, { framework: "amazon_lp", id: "alp-ownership" })).toBe("thin");
      expect(readiness(d, [{ framework: "amazon_lp", id: "alp-ownership", label: "Ownership" }], "amazon_lp").rows[0].stories.map((x) => x.id)).toEqual([story.id]);

      const tz = structuredClone(graphOutSample);
      tz.experiences[0].claims[0].confirmed_at = "2026-12-04T10:40:27.590338+00:00";
      fetch.mockImplementationOnce(async () => respond(tz));
      expect((await client.getGraph()).status).toBe("ok");
      const moved = structuredClone(graphOutSample);
      moved.experiences[0].claims[0].experience_id = "elsewhere";
      fetch.mockImplementationOnce(async () => respond(moved));
      expect(await client.getGraph()).toEqual({ status: "unavailable", cause: "malformed" });
   });

   it("counts only accepted mappings on grounded stories toward coverage", async () => {
      const { client, fetch } = setup(sampleGraph());
      const own = { framework: "general" as const, id: "ownership" };
      const tech = { framework: "general" as const, id: "technical-judgment" };
      let g = ok(await client.getGraph());
      expect(coverageOf(g, own)).toBe("thin");
      expect(coverageOf(g, tech)).toBe("gap");
      ok(await client.acceptMapping("sty-sample-migration", "general", "technical-judgment"));
      expect(fetch.mock.calls.at(-1)?.[0]).toBe("http://fake.local/me/prep/stories/sty-sample-migration/mappings/general/technical-judgment/accept");
      ok(await client.addMapping("sty-sample-migration", { framework: "general", competency_id: "communication", strength: "supporting" }));
      g = ok(await client.getGraph());
      expect(coverageOf(g, tech)).toBe("thin");
      expect(g.mappings.find((m) => m.competency_id === "communication")).toMatchObject({ origin: "user", accepted: true });
      expect(readiness(g, GENERAL_COMPETENCIES, "general")).toMatchObject({ thin: 3, covered: 0 });
      ok(await client.deleteMapping("sty-sample-migration", "general", "communication"));
      expect((await client.addMapping("sty-sample-migration", { framework: "general", competency_id: "Ownership", strength: "primary" })).status).toBe("invalid");
   });

   it("keeps confidential facts out of prep unless asked", () => {
      const g = sampleGraph();
      expect(prepFacts(g, "sty-sample-vendor", false)).toEqual({ shown: [], hidden: 1 });
      expect(prepFacts(g, "sty-sample-vendor", true).shown).toHaveLength(1);
   });

   it("deletes an experience with its facts and links; stories survive", async () => {
      const { client } = setup(sampleGraph());
      expect(deletionImpact(sampleGraph(), "exp-sample-migration")).toEqual({ claims: 3, stories: 1 });
      ok(await client.deleteExperience("exp-sample-migration"));
      const g = ok(await client.getGraph());
      expect(g.stories).toHaveLength(2);
      expect(g.claims.some((c) => c.experience_id === "exp-sample-migration")).toBe(false);
      expect(g.story_claims.some((l) => l.claim_id === "clm-s1")).toBe(false);
   });


   it("creates, reads, updates and deletes missions; readiness and the prep sheet are derived on every read", async () => {
      const { client, api } = setup(sampleGraph());
      const created = ok(
         await client.createMission({
            company: "Acme Robotics",
            role: "Senior engineer",
            interview_on: "2027-01-15",
            framework: "general",
            competency_ids: ["ownership", "collaboration"],
         }),
      );
      expect(created).toMatchObject({ status: "active", version: 1 });
      expect(created.readiness).toEqual([
         { competency_id: "ownership", status: "thin", story_ids: ["sty-sample-migration"] },
         { competency_id: "collaboration", status: "gap", story_ids: [] },
      ]);
      expect((ok(await client.getGraph())).missions.map((m) => m.id)).toContain(created.id);

      const detail = ok(await client.getMissionDetail(created.id));
      expect(detail.plan).toEqual([
         { competency_id: "ownership", action: "strengthen", story_ids: ["sty-sample-migration"] },
         { competency_id: "collaboration", action: "capture_story", story_ids: [] },
      ]);
      expect(detail.prep_sheet.competencies[0].stories[0].facts.map((f) => f.claim_id)).toEqual(["clm-s1", "clm-s2"]);

      const updated = ok(await client.updateMission(created.id, { expected_version: 1, status: "archived", interview_on: null }));
      expect(updated).toMatchObject({ status: "archived", interview_on: null, version: 2 });
      expect(await client.updateMission(created.id, { expected_version: 1, role: "x" })).toEqual({ status: "conflict", currentVersion: 2 });
      ok(await client.deleteMission(created.id));
      expect(api.snapshot().missions.some((m) => m.id === created.id)).toBe(false);
      const doc = ok(await client.exportJson()) as unknown as { behavioral_v2: { missions: unknown[] } };
      expect(doc.behavioral_v2.missions).toHaveLength(1); // the sample mission remains
      expect(doc.behavioral_v2.missions[0]).not.toHaveProperty("readiness");
   });

   it("imports pasted résumé text as unconfirmed extractive facts; batch rows carry no input text or user identifier", async () => {
      const { client, api } = setup();
      ok(await client.createExperience({ kind: "role", title: "Role", started_on: "2024-01" }));
      const exp = api.snapshot().experiences[0];
      const text = "I led the migration to the queue system. Delivery improved by 40% after launch.";
      const created = ok(await client.createImport({ experience_id: exp.id, source: "resume_text", text }));

      expect(created.batch).toMatchObject({ source: "resume_text", status: "completed", claim_count: 2, version: 1 });
      expect(Object.keys(created.batch).sort()).toEqual(["claim_count", "created_at", "id", "source", "status", "updated_at", "version"]);
      expect(created.claims).toHaveLength(2);
      expect(created.claims.every((c) => c.status === "suggested" && c.provenance === "resume_import" && c.sensitivity === "normal" && c.confirmed_at === null)).toBe(true);
      expect(created.claims.every((c) => text.includes(c.source_excerpt ?? ""))).toBe(true);
      expect(created.missing).toEqual([]);
      expect(api.snapshot().claims.filter((c) => c.provenance === "resume_import")).toHaveLength(2);

      const listed = ok(await client.listImports());
      expect(listed.map((row) => row.id)).toEqual([created.batch.id]);
      const doc = ok(await client.exportJson()) as unknown as { behavioral_v2: { import_batches: unknown[] } };
      expect(doc.behavioral_v2.import_batches).toHaveLength(1);
      expect(JSON.stringify(doc.behavioral_v2.import_batches[0])).not.toContain(text);

      ok(await client.deleteImport(created.batch.id));
      expect(ok(await client.listImports())).toEqual([]);
      expect(api.snapshot().claims.filter((c) => c.provenance === "resume_import")).toHaveLength(2);
      expect((await client.createImport({ experience_id: exp.id, source: "profile_text", text: "" })).status).toBe("invalid");
   });

   it("omits résumé contact/header/target lines and reports extraction past ten candidates", async () => {
      const { client, api } = setup();
      ok(await client.createExperience({ kind: "role", title: "Role", started_on: "2024-01" }));
      const exp = api.snapshot().experiences[0];
      const bullets = Array.from({ length: 11 }, (_, index) => `Led migration workstream ${index + 1}.`).join("\n");
      const pasted = `Amina Example\namina@example.com\nExperience\nTarget: reduce latency by 40 percent.\nThe goal is to reduce latency by another 20 percent.\n${bullets}`;
      const created = ok(await client.createImport({ experience_id: exp.id, source: "resume_text", text: pasted }));

      expect(created.claims).toHaveLength(10);
      expect(created.claims.every((claim) => !claim.text.includes("Amina") && !claim.text.includes("@example") && claim.text !== "Experience" && !claim.text.includes("Target:") && !claim.text.includes("goal is to"))).toBe(true);
      expect(created.missing).toContain("Only the first ten import segments were extracted; paste the remaining segments separately.");
   });

   it("keeps common action bullets, achieved targets and project links extractive", async () => {
      const { client, api } = setup();
      ok(await client.createExperience({ kind: "role", title: "Role", started_on: "2024-01" }));
      const exp = api.snapshot().experiences[0];
      const created = ok(
         await client.createImport({
            experience_id: exp.id,
            source: "resume_text",
            text: "https://github.com/reduced-motion\nMaintained production services.\nReduced latency below the target by 40 percent.\nLaunched https://example.com after the migration.\n- Target: reduce latency by another 20 percent.",
         }),
      );

      const texts = created.claims.map((claim) => claim.text);
      expect(texts).toEqual([
         "Maintained production services.",
         "Reduced latency below the target by 40 percent.",
         "Launched https://example.com after the migration.",
      ]);
   });

   it("keeps bulleted action verbs as import candidates", async () => {
      const { client, api } = setup();
      ok(await client.createExperience({ kind: "role", title: "Role", started_on: "2024-01" }));
      const exp = api.snapshot().experiences[0];
      const created = ok(
         await client.createImport({
            experience_id: exp.id,
            source: "resume_text",
            text: "• Built a CI pipeline.\n- Maintained production services.\n① Launched the internal dashboard.\n2) Led the migration.",
         }),
      );

      expect(created.claims.map((claim) => claim.text)).toEqual([
         "• Built a CI pipeline.",
         "- Maintained production services.",
         "① Launched the internal dashboard.",
         "2) Led the migration.",
      ]);
      expect(created.claims.map((claim) => claim.kind)).toEqual(["action", "action", "result", "action"]);
   });

   it("omits future plans without dropping completed planned actions", async () => {
      const { client, api } = setup();
      ok(await client.createExperience({ kind: "role", title: "Role", started_on: "2024-01" }));
      const exp = api.snapshot().experiences[0];
      const created = ok(
         await client.createImport({
            experience_id: exp.id,
            source: "resume_text",
            text: "I plan to lead the migration next year.\nI currently plan to lead the migration next year.\nI plan on leading the migration next year.\nI plan for a 20 percent increase next year.\nI plan for a 20% increase next year.\nOnce the migration is completed, I plan to reduce latency by 20 percent.\nI am expected to reduce latency by 20 percent next quarter.\nThe launch is planned for next year.\nThe projected savings were 20 percent.\nOur projected revenue will increase by 20 percent next year.\nRevenue is projected at 20 percent above last year.\nI planned and led the migration.\nCreated a training plan for new hires.\nCreated a runbook that explains how we plan for outages.\nCreated a contingency plan for 20% budget cuts.\nI led the migration that was planned by the infrastructure team.\nI plan on-call rotations.\nI plan for peak demand.\nI planned for scale and led the migration.\nDelivered two weeks earlier than expected.\nDelivered the expected savings.",
         }),
      );

      expect(created.claims.map((claim) => claim.text)).toEqual([
         "I planned and led the migration.",
         "Created a training plan for new hires.",
         "Created a runbook that explains how we plan for outages.",
         "Created a contingency plan for 20% budget cuts.",
         "I led the migration that was planned by the infrastructure team.",
         "I plan on-call rotations.",
         "I plan for peak demand.",
         "I planned for scale and led the migration.",
         "Delivered two weeks earlier than expected.",
         "Delivered the expected savings.",
      ]);
      expect(created.claims.map((claim) => claim.kind)).toEqual([
         "action",
         "action",
         "action",
         "action",
         "action",
         "action",
         "action",
         "action",
         "result",
         "result",
      ]);
   });

   it("does not reuse a reloaded import batch id or delete multiple batches at once", async () => {
      const existing: ImportBatch = {
         id: "imp-0001",
         source: "resume_text",
         status: "completed",
         claim_count: 0,
         version: 1,
         created_at: "2026-01-06T09:00:00.000Z",
         updated_at: "2026-01-06T09:00:00.000Z",
      };
      const api = createFakeBehavioralApi({ initial: sampleGraph(), initialImportBatches: [existing] });
      const client = createBehavioralClient({ baseUrl: "http://fake.local", getAccessToken: async () => "t", fetch: api.fetch });
      const created = ok(await client.createImport({ experience_id: "exp-sample-migration", source: "resume_text", text: "I led the migration." }));

      expect(created.batch.id).not.toBe(existing.id);
      expect(ok(await client.listImports()).map((row) => row.id)).toEqual([created.batch.id, existing.id]);
      ok(await client.deleteImport(created.batch.id));
      expect(ok(await client.listImports()).map((row) => row.id)).toEqual([existing.id]);
   });

   it("import batch metadata can survive a fake reload without the pasted input", async () => {
      let saved: ImportBatch[] = [];
      const first = createFakeBehavioralApi({ onImportBatches: (batches) => (saved = batches) });
      const c1 = createBehavioralClient({ baseUrl: "http://fake.local", getAccessToken: async () => "t", fetch: first.fetch });
      ok(await c1.createExperience({ kind: "role", title: "Role", started_on: "2024-01" }));
      const exp = first.snapshot().experiences[0];
      const pasted = "I led the queue migration. Delivery improved by 40%.";
      const created = ok(await c1.createImport({ experience_id: exp.id, source: "resume_text", text: pasted }));
      expect(saved).toHaveLength(1);
      expect(JSON.stringify(saved)).not.toContain(pasted);

      const reloaded = createFakeBehavioralApi({ initial: first.snapshot(), initialImportBatches: saved });
      const c2 = createBehavioralClient({ baseUrl: "http://fake.local", getAccessToken: async () => "t", fetch: reloaded.fetch });
      expect(ok(await c2.listImports()).map((row) => row.id)).toEqual([created.batch.id]);
   });



   it("rejects inconsistent check-in state envelopes", () => {
      const preference = {
         id: "chk",
         cadence: "weekly",
         weekday: 1,
         last_prompted_at: null,
         snoozed_until: null,
         version: 1,
         created_at: "2026-01-06T09:00:00Z",
         updated_at: "2026-01-06T09:00:00Z",
      };
      expect(isCheckInState({ preference, due: true, active: false, prompt: null })).toBe(true);
      expect(isCheckInState({ preference, due: false, active: true, prompt: null })).toBe(false);
      expect(isCheckInState({ preference, due: false, active: false, prompt: { experience_id: null, text: "x" } })).toBe(false);
   });

   it("runs the weekly check-in lifecycle without storing the answer or outcome", async () => {
      const { client, api } = setup(sampleGraph());
      const weekday = (new Date().getUTCDay() + 6) % 7;
      const initial = ok(await client.getCheckIn());
      expect(initial).toEqual({ preference: null, due: false, active: false, prompt: null });

      const created = ok(await client.createCheckIn({ weekday }));
      expect(created).toMatchObject({ cadence: "weekly", weekday, version: 1, last_prompted_at: null });
      expect(await client.createCheckIn({ weekday })).toMatchObject({ status: "invalid" });
      const due = ok(await client.getCheckIn());
      expect(due).toMatchObject({ due: true, active: false, prompt: null });

      const exp = api.snapshot().experiences.find((row) => row.status === "active");
      expect(exp).toBeDefined();
      const before = await client.addClaim(exp!.id, { kind: "action", text: "Before activation.", provenance: "check_in" });
      expect(before).toMatchObject({ status: "invalid" });

      const activated = ok(await client.activateCheckInPrompt(1));
      expect(activated.preference).toMatchObject({ version: 2 });
      expect(activated.preference.last_prompted_at).not.toBeNull();
      expect(activated.prompt.text).toContain("this week");
      const active = ok(await client.getCheckIn());
      expect(active).toMatchObject({ due: false, active: true, prompt: activated.prompt });

      ok(await client.addClaim(exp!.id, { kind: "action", text: "I reduced the retry backlog.", provenance: "check_in", source_excerpt: "I reduced the retry backlog." }));
      const saved = api.snapshot().claims.at(-1);
      expect(saved).toMatchObject({ status: "suggested", provenance: "check_in", source_excerpt: "I reduced the retry backlog." });

      const skipped = ok(await client.skipCheckIn(2));
      expect(skipped).toMatchObject({ version: 3 });
      expect(skipped.snoozed_until).not.toBeNull();
      expect(ok(await client.getCheckIn())).toMatchObject({ due: false, active: false, prompt: null });
      expect(await client.addClaim(exp!.id, { kind: "action", text: "After skip.", provenance: "check_in" })).toMatchObject({ status: "invalid" });

      const doc = ok(await client.exportJson()) as unknown as { behavioral_v2: { check_in_preferences: unknown[] } };
      expect(doc.behavioral_v2.check_in_preferences).toHaveLength(1);
      expect(JSON.stringify(doc.behavioral_v2.check_in_preferences)).not.toContain("What changed this week");
   });

   it("suppresses partial check-in cycles on creation and rescheduling", async () => {
      const { client } = setup();
      const today = (new Date().getUTCDay() + 6) % 7;
      const tomorrow = (today + 1) % 7;

      const created = ok(await client.createCheckIn({ weekday: tomorrow }));
      expect(created.snoozed_until).not.toBeNull();
      expect(ok(await client.getCheckIn())).toMatchObject({ due: false, active: false, prompt: null });
      expect(await client.activateCheckInPrompt(1)).toMatchObject({ status: "invalid" });

      const movedToday = ok(await client.updateCheckIn({ cadence: "weekly", weekday: today, expected_version: 1 }));
      expect(movedToday.snoozed_until).toBeNull();
      expect(ok(await client.getCheckIn())).toMatchObject({ due: true });

      const movedTomorrow = ok(await client.updateCheckIn({ cadence: "weekly", weekday: tomorrow, expected_version: 2 }));
      expect(movedTomorrow.snoozed_until).not.toBeNull();
      expect(ok(await client.getCheckIn())).toMatchObject({ due: false, active: false, prompt: null });
   });

   it("updates, resets and derives a generic check-in prompt; delete-all clears only metadata", async () => {
      const { client, api } = setup();
      const weekday = (new Date().getUTCDay() + 6) % 7;
      ok(await client.createCheckIn({ weekday }));
      const updated = ok(await client.updateCheckIn({ cadence: "off", weekday, expected_version: 1 }));
      expect(updated).toMatchObject({ cadence: "off", version: 2 });
      expect(ok(await client.getCheckIn())).toMatchObject({ due: false, active: false, prompt: null });
      expect(await client.updateCheckIn({ cadence: "weekly", weekday, expected_version: 1 })).toEqual({ status: "conflict", currentVersion: 2 });

      ok(await client.updateCheckIn({ cadence: "weekly", weekday, expected_version: 2 }));
      const activated = ok(await client.activateCheckInPrompt(3));
      expect(activated.prompt).toEqual({ experience_id: null, text: "What changed in your work this week? Name one action, result, or lesson in your own words." });

      ok(await client.deleteCheckIn());
      expect(ok(await client.getCheckIn()).preference).toBeNull();
      expect(api.snapshotCheckIn()).toBeNull();

      ok(await client.createCheckIn({ weekday }));
      ok(await client.deleteAll());
      expect(api.snapshotCheckIn()).toBeNull();
   });

   it("creates, derives, reviews, resets and exports recall scheduling without storing outcomes", async () => {
      const { client, api } = setup(sampleGraph());
      const storyId = "sty-sample-migration";
      ok(await client.addQuestion(storyId, { content_id: "lesson.amazon-leadership-principles", question_id: "alp-ownership-01", question_snapshot: "Tell me about a time you took ownership." }));
      ok(await client.addQuestion(storyId, { content_id: "lesson.a", question_id: "z", question_snapshot: "Prefix content sorts first." }));
      ok(await client.addQuestion(storyId, { content_id: "lesson.a-b", question_id: "a", question_snapshot: "Extended content sorts second." }));

      const created = ok(await client.createRecallCard(storyId));
      expect(created.card).toMatchObject({ story_id: storyId, interval_days: 1, ease: 2.5, version: 1 });
      expect(created.card.due_on).toBe(new Date().toISOString().slice(0, 10));
      expect(created.rehearsal).toMatchObject({ story_id: storyId, status: "draft", rehearsal_count: 0, last_rehearsed_at: null });
      expect((await client.createRecallCard(storyId)).status).toBe("invalid");

      const listed = ok(await client.listRecallCards());
      expect(listed).toHaveLength(1);
      expect(listed[0].prompts).toEqual([
         { kind: "question", content_id: "lesson.a", question_id: "z", text: "Prefix content sorts first." },
         { kind: "question", content_id: "lesson.a-b", question_id: "a", text: "Extended content sorts second." },
         { kind: "question", content_id: "lesson.amazon-leadership-principles", question_id: "alp-ownership-01", text: "Tell me about a time you took ownership." },
      ]);
      expect(JSON.stringify(listed[0])).not.toContain("user_id");

      const reviewed = ok(await client.reviewRecallCard(storyId, { outcome: "good", expected_version: 1 }));
      expect(reviewed.card).toMatchObject({ interval_days: 3, ease: 2.5, version: 2 });
      expect(reviewed.rehearsal).toMatchObject({ rehearsal_count: 1, version: 2 });
      expect(reviewed.rehearsal.last_rehearsed_at).not.toBeNull();
      expect(JSON.stringify(api.snapshotRecall())).not.toContain('"good"');
      expect(await client.reviewRecallCard(storyId, { outcome: "easy", expected_version: 1 })).toEqual({ status: "conflict", currentVersion: 2 });

      const rehearsal = ok(await client.updateRehearsal(storyId, { status: "ready", expected_version: 2 }));
      expect(rehearsal).toMatchObject({ status: "ready", rehearsal_count: 1, version: 3 });

      const doc = ok(await client.exportJson()) as unknown as { behavioral_v2: { recall_cards: unknown[]; story_rehearsals: unknown[] } };
      expect(doc.behavioral_v2.recall_cards).toHaveLength(1);
      expect(doc.behavioral_v2.story_rehearsals).toHaveLength(1);

      ok(await client.deleteRehearsal(storyId));
      expect(ok(await client.listRecallCards())[0].rehearsal).toBeNull();
      expect(api.snapshotRecall().cards).toHaveLength(1);
      ok(await client.deleteRecallCard(storyId));
      expect(ok(await client.listRecallCards())).toEqual([]);
      expect(api.snapshot().stories.some((story) => story.id === storyId)).toBe(true);
   });

   it("keeps recall state through a fake reload and clears it on delete-all", async () => {
      let saved = { cards: [] as never[], rehearsals: [] as never[] };
      const first = createFakeBehavioralApi({ initial: sampleGraph(), onRecallState: (cards, rehearsals) => (saved = { cards: cards as never[], rehearsals: rehearsals as never[] }) });
      const c1 = createBehavioralClient({ baseUrl: "http://fake.local", getAccessToken: async () => "t", fetch: first.fetch });
      const created = ok(await c1.createRecallCard("sty-sample-migration"));
      expect(saved.cards).toHaveLength(1);

      const reloaded = createFakeBehavioralApi({ initial: first.snapshot(), initialRecallCards: saved.cards, initialRehearsals: saved.rehearsals });
      const c2 = createBehavioralClient({ baseUrl: "http://fake.local", getAccessToken: async () => "t", fetch: reloaded.fetch });
      expect(ok(await c2.listRecallCards())[0].card.id).toBe(created.card.id);

      const second = ok(await c2.createRecallCard("sty-sample-vendor"));
      const ids = [created.card.id, created.rehearsal.id, second.card.id, second.rehearsal.id];
      expect(new Set(ids).size).toBe(ids.length);
      ok(await c2.deleteAll());
      expect(reloaded.snapshotRecall()).toEqual({ cards: [], rehearsals: [] });
   });

   it("creates, appends, debriefs, exports and deletes text mock sessions without user IDs", async () => {
      const { client } = setup(sampleGraph());
      const created = ok(await client.createPracticeSession({ mission_id: "mis-sample-acme", mode: "text", turns: [] }));
      expect(created).toMatchObject({ mission_id: "mis-sample-acme", mode: "text", turns: [], debrief: null, version: 1 });
      expect(created).not.toHaveProperty("user_id");

      const turn = {
         content_id: "lesson.amazon-leadership-principles",
         question_id: "alp-ownership-01",
         prompt_snapshot: "Tell me about a time you owned a difficult migration.",
         transcript: "When the queue was retired, I owned the migration plan. Checkout latency dropped by 40 percent.",
      };
      const withTurn = ok(await client.updatePracticeSession(created.id, { expected_version: 1, turn }));
      expect(withTurn.turns).toEqual([turn]);
      expect(withTurn.version).toBe(2);
      expect(await client.updatePracticeSession(created.id, { expected_version: 1, turn })).toEqual({ status: "conflict", currentVersion: 2 });

      const debrief = { strengths: ["the answer says what you did yourself."], missing: [] };
      const withDebrief = ok(await client.updatePracticeSession(created.id, { expected_version: 2, debrief }));
      expect(withDebrief.debrief).toEqual(debrief);
      expect(ok(await client.getPracticeSession(created.id))).toMatchObject({ turns: [turn], debrief });
      expect(ok(await client.listPracticeSessions())[0]).toMatchObject({ id: created.id, turns: [turn] });

      ok(await client.addClaim("exp-sample-migration", { kind: "result", text: "Checkout latency dropped by 40 percent.", provenance: "debrief", source_excerpt: "Checkout latency dropped by 40 percent." }));
      const claim = ok(await client.getGraph()).claims.find((row) => row.provenance === "debrief");
      expect(claim).toMatchObject({ status: "suggested", confirmed_at: null });

      const doc = ok(await client.exportJson()) as unknown as { behavioral_v2: { practice_sessions: Record<string, unknown>[] } };
      expect(doc.behavioral_v2.practice_sessions[0]).toMatchObject({ id: created.id, turns: [turn], debrief });
      expect(doc.behavioral_v2.practice_sessions[0]).not.toHaveProperty("user_id");

      ok(await client.deleteMission("mis-sample-acme"));
      expect(ok(await client.getPracticeSession(created.id)).mission_id).toBeNull();
      ok(await client.deletePracticeSession(created.id));
      expect(ok(await client.listPracticeSessions())).toEqual([]);
   });

   it("reloads practice sessions through the fake persistence seam and delete-all clears them", async () => {
      const seen: PracticeSession[][] = [];
      const first = createFakeBehavioralApi({ initial: sampleGraph(), onChange: (_graph, _revisions, sessions) => seen.push(sessions ?? []) });
      const c1 = createBehavioralClient({ baseUrl: "http://fake.local", getAccessToken: async () => "t", fetch: first.fetch });
      const created = ok(await c1.createPracticeSession({ turns: [{ prompt_snapshot: "Prompt", transcript: "I answered it." }] }));
      expect(seen.at(-1)?.map((row) => row.id)).toContain(created.id);

      const reloaded = createFakeBehavioralApi({ initial: sampleGraph(), initialPracticeSessions: seen.at(-1) });
      const c2 = createBehavioralClient({ baseUrl: "http://fake.local", getAccessToken: async () => "t", fetch: reloaded.fetch });
      expect(ok(await c2.listPracticeSessions()).map((row) => row.id)).toContain(created.id);
      ok(await c2.deleteAll());
      expect(ok(await c2.listPracticeSessions())).toEqual([]);
   });

   it("accepts a voice session mode and rejects one-sided question identity, explicit null patch fields and a twelfth turn shape", async () => {
      const { client } = setup();
      expect(ok(await client.createPracticeSession({ mode: "voice" })).mode).toBe("voice");
      const created = ok(await client.createPracticeSession({ turns: [] }));
      const badTurn = { content_id: "lesson.amazon-leadership-principles", prompt_snapshot: "Question", transcript: "Answer" };
      expect((await client.updatePracticeSession(created.id, { expected_version: 1, turn: badTurn as never })).status).toBe("invalid");
      expect((await client.updatePracticeSession(created.id, { expected_version: 1, debrief: null as never })).status).toBe("invalid");
      const longTurn = { prompt_snapshot: "Question", transcript: "Answer" };
      expect((await client.createPracticeSession({ turns: Array(11).fill(longTurn) })).status).toBe("invalid");
   });

   it("links promotion evidence live, derives coverage, exports packets and clears only promotion state", async () => {
      const { client, api } = setup(sampleGraph());
      expect(ok(await client.getPromotion()).summary).toEqual({ total: 0, covered: 0, thin: 0, gap: 0 });

      const criterion = ok(await client.createPromotionCriterion({ label: "Mentors engineers", level_name: "Senior" }));
      expect(criterion).toMatchObject({ position: 0, version: 1 });
      const second = ok(await client.createPromotionCriterion({ label: "Sets technical direction", level_name: "Staff" }));
      expect(second.position).toBe(1);

      const firstLink = ok(await client.addPromotionEvidence(criterion.id, "clm-s1"));
      expect(firstLink).toMatchObject({ criterion_id: criterion.id, claim_id: "clm-s1" });
      expect(ok(await client.addPromotionEvidence(criterion.id, "clm-s1"))).toEqual(firstLink);
      ok(await client.addPromotionEvidence(criterion.id, "clm-s3"));
      expect((await client.addPromotionEvidence(criterion.id, "clm-s6")).status).toBe("invalid");

      const readiness = ok(await client.getPromotion());
      const row = readiness.criteria.find((entry) => entry.criterion.id === criterion.id)!;
      expect(row).toMatchObject({ status: "thin", confirmed_evidence_count: 1, non_counting_evidence_count: 1 });
      expect(row.evidence.map((entry) => entry.claim_id)).toEqual(expect.arrayContaining(["clm-s1", "clm-s3"]));
      expect(JSON.stringify(readiness)).not.toContain("user_id");

      ok(await client.decideClaim("clm-s3", { decision: "confirm", expected_version: 1 }));
      expect(ok(await client.getPromotion()).criteria.find((entry) => entry.criterion.id === criterion.id)).toMatchObject({ status: "covered", confirmed_evidence_count: 2, non_counting_evidence_count: 0 });

      const confidentialCriterion = ok(await client.createPromotionCriterion({ label: "Handles confidential negotiation", level_name: "Senior" }));
      ok(await client.addPromotionEvidence(confidentialCriterion.id, "clm-s5"));
      const packet = ok(await client.getPromotionPacket());
      expect(packet.include_confidential).toBe(false);
      expect(packet.omitted_confidential_count).toBe(1);
      expect(packet.markdown).not.toContain("Negotiated the vendor contract");
      expect(packet.markdown).toContain("Mentors engineers");
      expect(packet.markdown).toContain("not a score");
      const included = ok(await client.getPromotionPacket(true));
      expect(included.omitted_confidential_count).toBe(0);
      expect(included.markdown).toContain("[confidential]");

      expect(await client.updatePromotionCriterion(criterion.id, { label: "Changed", level_name: "Senior", position: 0, expected_version: 0 })).toEqual({ status: "conflict", currentVersion: 1 });
      const updated = ok(await client.updatePromotionCriterion(criterion.id, { label: "Mentors\nengineers", level_name: "Senior", position: 4, expected_version: 1 }));
      expect(updated).toMatchObject({ position: 4, version: 2 });
      expect(ok(await client.getPromotionPacket()).markdown).toContain("Mentors engineers");
      expect(ok(await client.getPromotionPacket()).markdown).not.toContain("Mentors\nengineers");

      const doc = ok(await client.exportJson()) as unknown as { behavioral_v2: { ladder_criteria: unknown[]; criterion_evidence: unknown[] } };
      expect(doc.behavioral_v2.ladder_criteria).toHaveLength(3);
      expect(doc.behavioral_v2.criterion_evidence).toHaveLength(3);

      ok(await client.deletePromotionEvidence(criterion.id, "clm-s3"));
      expect(ok(await client.getPromotion()).criteria.find((entry) => entry.criterion.id === criterion.id)).toMatchObject({ status: "thin", confirmed_evidence_count: 1 });
      ok(await client.deletePromotionCriterion(confidentialCriterion.id));
      expect(ok(await client.getPromotion()).criteria.some((entry) => entry.criterion.id === confidentialCriterion.id)).toBe(false);
      expect(api.snapshot().claims.some((claim) => claim.id === "clm-s5")).toBe(true);

      ok(await client.deleteAll());
      expect(ok(await client.getPromotion()).criteria).toEqual([]);
   });

   it("creates copy-only profile suggestions from canonical confirmed facts and refuses unconfirmed or undisclosed confidential facts", async () => {
      const { client } = setup(sampleGraph());
      const claimInput = (id: string, kind: "action" | "metric", text: string) => ({ id, kind, text });
      expect((await client.profileSuggestion({ claims: [claimInput("clm-s3", "action", "stale client text")] })).status).toBe("invalid");
      expect((await client.profileSuggestion({ claims: [claimInput("clm-s5", "action", "stale client text")] })).status).toBe("invalid");

      const result = ok(
         await client.profileSuggestion({
            claims: [
               claimInput("clm-s1", "action", "stale client text"),
               claimInput("clm-s2", "metric", "stale client text"),
               claimInput("clm-s1", "action", "duplicate id"),
            ],
         }),
      );
      expect(result.action).toBe("profile_suggestion");
      expect(result.result.resume.length).toBeGreaterThan(0);
      expect(result.result.linkedin.length).toBeGreaterThan(0);
      expect(result.result.resume[0].text).toContain("I owned the cut-over plan");
      expect(result.result.resume[0].text).not.toContain("stale client text");
      expect(result.result.resume.every((row) => ["summary", "bullet"].includes(row.kind))).toBe(true);
      expect(result.result.linkedin.every((row) => ["about", "experience"].includes(row.kind))).toBe(true);
      expect(result.result.resume.flatMap((row) => row.claim_ids).every((id) => ["clm-s1", "clm-s2"].includes(id))).toBe(true);
      expect(JSON.stringify(result)).not.toContain("exp-sample");

      const confidential = ok(await client.profileSuggestion({ claims: [claimInput("clm-s5", "action", "stale client text")], include_confidential: true }));
      expect(confidential.result.resume.some((row) => row.text.includes("Negotiated the vendor contract"))).toBe(true);
      expect(ok(await client.getGraph()).claims.find((claim) => claim.id === "clm-s1")?.version).toBe(1);
   });

   it("keeps a late result or metric in copy-only profile drafts", async () => {
      const initial = sampleGraph();
      initial.claims.find((claim) => claim.id === "clm-s3")!.status = "confirmed";
      const { client } = setup(initial);
      const inputs = [
         { id: "clm-s5", kind: "action" as const, text: "stale" },
         { id: "clm-s1", kind: "action" as const, text: "stale" },
         { id: "clm-s3", kind: "scope" as const, text: "stale" },
         { id: "clm-s2", kind: "metric" as const, text: "stale" },
      ];
      const result = ok(await client.profileSuggestion({ claims: inputs, include_confidential: true }));
      expect(result.result.missing).toEqual([]);
      expect(result.result.resume.map((row) => row.text).join("\n")).toContain("Checkout p99 latency dropped from 900 ms to 300 ms.");
      expect(result.result.linkedin.map((row) => row.text).join("\n")).toContain("Checkout p99 latency dropped from 900 ms to 300 ms.");
   });

   it("keeps promotion state through a fake reload and clears it on delete-all", async () => {
      let saved = { criteria: [] as never[], evidence: [] as never[] };
      const first = createFakeBehavioralApi({ initial: sampleGraph(), onPromotionState: (criteria, evidence) => (saved = { criteria: criteria as never[], evidence: evidence as never[] }) });
      const c1 = createBehavioralClient({ baseUrl: "http://fake.local", getAccessToken: async () => "t", fetch: first.fetch });
      const criterion = ok(await c1.createPromotionCriterion({ label: "Persisted", level_name: "Senior" }));
      ok(await c1.addPromotionEvidence(criterion.id, "clm-s1"));
      expect(saved.criteria).toHaveLength(1);
      expect(saved.evidence).toHaveLength(1);

      const reloaded = createFakeBehavioralApi({ initial: first.snapshot(), initialPromotionCriteria: saved.criteria, initialPromotionEvidence: saved.evidence });
      const c2 = createBehavioralClient({ baseUrl: "http://fake.local", getAccessToken: async () => "t", fetch: reloaded.fetch });
      expect(ok(await c2.getPromotion()).criteria[0].criterion.id).toBe(criterion.id);
      ok(await c2.deleteAll());
      expect(ok(await c2.getPromotion()).criteria).toEqual([]);
   });

   it("accepts separate voice consent, transcribes raw WAV bytes without storing them, and withdraws consent", async () => {
      const { client, fetch } = setup();
      const initial = ok(await client.getVoiceConsent());
      expect(initial).toMatchObject({ document_id: "behavioral-voice", accepted: false, voice_available: true });
      const acceptedConsent = ok(await client.acceptVoiceConsent(initial.required_version ?? ""));
      expect(acceptedConsent.accepted).toBe(true);
      const created = ok(await client.createPracticeSession({ mode: "voice", turns: [] }));
      const wav = new Uint8Array([82, 73, 70, 70, 1, 2, 3]);
      const out = ok(await client.transcribePracticeTurn(created.id, wav));
      expect(out.transcript).toContain("incident response");
      const request = fetch.mock.calls.at(-1);
      expect(request?.[0]).toBe(`http://fake.local/me/prep/practice-sessions/${created.id}/transcribe`);
      expect(request?.[1]?.headers).toMatchObject({ "Content-Type": "audio/wav" });
      expect(new Uint8Array(request?.[1]?.body as ArrayBuffer)).toEqual(wav);
      expect(ok(await client.getPracticeSession(created.id)).turns).toEqual([]);
      const exported = ok(await client.exportJson());
      expect(exported.ai_consent).toEqual([expect.objectContaining({ document_id: "behavioral-voice" })]);
      expect(JSON.stringify(exported)).not.toContain(out.transcript);
      expect(ok(await client.withdrawVoiceConsent()).accepted).toBe(false);
   });

   it("links questions by P7 identity; exports through the P7 document and deletes everything through P7 delete-all", async () => {
      const { client, fetch } = setup(sampleGraph());
      ok(await client.addQuestion("sty-sample-migration", { content_id: "lesson.amazon-leadership-principles", question_id: "alp-ownership-01", question_snapshot: "Tell me about a time you took on something outside your role." }));
      expect(ok(await client.getGraph()).story_questions).toHaveLength(1);
      const doc = ok(await client.exportJson());
      expect(fetch.mock.calls.at(-1)?.[0]).toBe("http://fake.local/me/prep/export?format=json");
      expect(doc).toMatchObject({ format_version: 2, behavioral_v2: { experiences: expect.any(Array), competency_mappings: expect.any(Array), claim_revisions: [], story_questions: expect.any(Array) } });
      const d = ok(await client.deleteAll());
      expect(d.deleted).toMatchObject({ stories: 2 });
      expect(ok(await client.getGraph()).experiences).toEqual([]);
   });
});

describe("offline capture and mapping helpers", () => {
   it("only splits the user's own sentences into unconfirmed suggestions", () => {
      const s = captureSuggestions("I moved the queue. Latency dropped by 40%.\nok", true);
      expect(s.map((x) => x.text)).toEqual(["I moved the queue.", "Latency dropped by 40%."]);
      expect(s.every((x) => x.confirm === false && x.sensitivity === "confidential")).toBe(true);
      expect(s[1].kind).toBe("metric");
   });

   it("hints mappings from confirmed, non-confidential facts only", () => {
      const g = sampleGraph();
      const claims = g.claims.filter((c) => ["clm-s1", "clm-s2", "clm-s5"].includes(c.id));
      const out = suggestMappings(claims, GENERAL_COMPETENCIES, new Set(["general:ownership"]));
      expect(out.length).toBeGreaterThan(0);
      expect(out.every((m) => m.framework === "general" && m.strength === "supporting")).toBe(true);
      expect(suggestMappings(claims.filter((c) => c.sensitivity === "confidential"), GENERAL_COMPETENCIES, new Set())).toEqual([]);
   });

   it("derives stable IDs from question stems", () => {
      expect(stemOf(["alp-ownership-01", "alp-ownership-02"])).toBe("alp-ownership");
      expect(stemOf(["a-01", "b-01"])).toBeNull();
   });
});
