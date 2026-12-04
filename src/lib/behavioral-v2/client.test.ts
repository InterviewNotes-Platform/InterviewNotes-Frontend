import { describe, expect, it, vi } from "vitest";
import { captureSuggestions, suggestMappings } from "./capture";
import { createBehavioralClient } from "./client";
import { coverageOf, deletionImpact, isGrounded, isStale, prepFacts, readiness } from "./derive";
import { createFakeBehavioralApi } from "./fake";
import { sampleGraph } from "./fixture";
import { GENERAL_COMPETENCIES, stemOf } from "./competencies";
import type { Graph } from "./types";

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

   it("creates manual facts confirmed and suggestions unconfirmed; a client cannot set status", async () => {
      const { client } = setup();
      const exp = ok(await client.createExperience({ kind: "role", title: "Role", started_on: "2024-01" }));
      const manual = ok(await client.addClaim(exp.id, { kind: "action", text: "I did a thing.", provenance: "manual" }));
      expect(manual).toMatchObject({ status: "confirmed" });
      expect(manual.confirmed_at).not.toBeNull();
      const suggested = ok(await client.addClaim(exp.id, { kind: "result", text: "It got faster.", provenance: "ai_capture" }));
      expect(suggested).toMatchObject({ status: "suggested", confirmed_at: null });
      const forced = await client.addClaim(exp.id, { kind: "result", text: "x", provenance: "ai_capture", ...({ status: "confirmed" } as object) });
      expect(forced.status).toBe("invalid");
   });

   it("confirms, edits, rejects with versions; a stale version conflicts", async () => {
      const { client } = setup(sampleGraph());
      const c = ok(await client.decideClaim("clm-s3", { decision: "confirm", version: 1, text: "Edited text." }));
      expect(c).toMatchObject({ status: "confirmed", text: "Edited text.", version: 2 });
      expect(await client.decideClaim("clm-s3", { decision: "reject", version: 1 })).toEqual({ status: "conflict", currentVersion: 2 });
      expect(ok(await client.decideClaim("clm-s3", { decision: "reject", version: 2 }))).toMatchObject({ status: "rejected", confirmed_at: null });
   });

   it("validates experiences", async () => {
      const { client } = setup();
      const r = await client.createExperience({ kind: "role", title: " ", started_on: "2024-13" });
      expect(r).toEqual({ status: "invalid", fields: [{ field: "title", reason: "required" }, { field: "started_on", reason: "invalid_format" }] });
   });

   it("grounds a story only on confirmed facts with a result, and flags a corrected fact as stale until reviewed", async () => {
      const { client } = setup(sampleGraph());
      let g = ok(await client.getGraph());
      expect(isGrounded(g, "sty-sample-migration")).toBe(true);
      expect(isGrounded(g, "sty-sample-vendor")).toBe(false);
      ok(await client.decideClaim("clm-s2", { decision: "confirm", version: 1, text: "p99 dropped to 310 ms." }));
      g = ok(await client.getGraph());
      expect(isStale(g, "sty-sample-migration")).toBe(true);
      ok(await client.linkClaim("sty-sample-migration", "clm-s2"));
      expect(isStale(ok(await client.getGraph()), "sty-sample-migration")).toBe(false);
      ok(await client.linkClaim("sty-sample-migration", "clm-s3"));
      expect(isGrounded(ok(await client.getGraph()), "sty-sample-migration")).toBe(false);
      expect((await client.linkClaim("sty-sample-migration", "clm-s6")).status).toBe("invalid");
   });

   it("counts only accepted mappings on grounded stories toward coverage", async () => {
      const { client } = setup(sampleGraph());
      const own = { framework: "general" as const, id: "ownership" };
      const tech = { framework: "general" as const, id: "technical-judgment" };
      let g = ok(await client.getGraph());
      expect(coverageOf(g, own)).toBe("thin");
      expect(coverageOf(g, tech)).toBe("gap");
      ok(
         await client.putMappings("sty-sample-migration", [
            { framework: "general", competency_id: "ownership", strength: "primary", origin: "user", accepted: true },
            { framework: "general", competency_id: "technical-judgment", strength: "supporting", origin: "suggested", accepted: true },
         ]),
      );
      g = ok(await client.getGraph());
      expect(coverageOf(g, tech)).toBe("thin");
      expect(readiness(g, GENERAL_COMPETENCIES, "general")).toMatchObject({ thin: 2, covered: 0 });
      const bad = await client.putMappings("sty-sample-migration", [{ framework: "general", competency_id: "Ownership", strength: "primary", origin: "user", accepted: false }]);
      expect(bad.status).toBe("invalid");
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

   it("links questions by P7 identity and deletes everything on delete-all", async () => {
      const { client } = setup(sampleGraph());
      ok(await client.linkQuestion("sty-sample-migration", "lesson.amazon-leadership-principles", "alp-ownership-01", "Ownership: question 1"));
      expect(ok(await client.getGraph()).story_questions).toHaveLength(1);
      const d = ok(await client.deleteAll());
      expect(d.deleted).toMatchObject({ experiences: 2, stories: 2, story_questions: 1 });
      expect(ok(await client.getGraph()).experiences).toEqual([]);
   });
});

describe("offline capture and mapping helpers", () => {
   it("only splits the user's own sentences into unconfirmed suggestions", () => {
      const s = captureSuggestions("I moved the queue. Latency dropped by 40%.\nok", true);
      expect(s.map((x) => x.text)).toEqual(["I moved the queue.", "Latency dropped by 40%."]);
      expect(s.every((x) => x.provenance === "ai_capture" && x.sensitivity === "confidential")).toBe(true);
      expect(s[1].kind).toBe("metric");
   });

   it("suggests unaccepted mappings from confirmed, non-confidential facts only", () => {
      const g = sampleGraph();
      const claims = g.claims.filter((c) => ["clm-s1", "clm-s2", "clm-s5"].includes(c.id));
      const out = suggestMappings(claims, GENERAL_COMPETENCIES, new Set(["general:ownership"]));
      expect(out.length).toBeGreaterThan(0);
      expect(out.every((m) => m.origin === "suggested" && !m.accepted)).toBe(true);
      expect(suggestMappings(claims.filter((c) => c.sensitivity === "confidential"), GENERAL_COMPETENCIES, new Set())).toEqual([]);
   });

   it("derives stable IDs from question stems", () => {
      expect(stemOf(["alp-ownership-01", "alp-ownership-02"])).toBe("alp-ownership");
      expect(stemOf(["a-01", "b-01"])).toBeNull();
   });
});
