import { describe, expect, it } from "vitest";
import { actionOf, editStory, storiesFor, acceptMapping, coverageOf, evidenceFor, isGrounded, missionPlan, neighbours, openFacts, pendingClaims, resultOf, setClaimStatus, storiesOf, correctClaim, staleStories, markReviewed } from "./derive";
import { SAMPLE_GRAPH, SAMPLE_TODAY } from "./fixture";

const story = (id: string) => SAMPLE_GRAPH.stories.find((s) => s.id === id)!;

describe("experience graph derivations", () => {
    it("lets one experience feed several stories", () => {
        expect(storiesOf(SAMPLE_GRAPH, "x-outage").map((s) => s.id)).toEqual(["s-rollback", "s-postmortem"]);
    });

    it("never treats a suggested claim as a fact", () => {
        expect(isGrounded(SAMPLE_GRAPH, story("s-rollback"))).toBe(false);
        expect(openFacts(SAMPLE_GRAPH, story("s-rollback")).map((c) => c.id)).toEqual(["c2"]);
        const confirmed = setClaimStatus(SAMPLE_GRAPH, "c2", "confirmed");
        expect(isGrounded(confirmed, story("s-rollback"))).toBe(true);
    });

    it("requires a confirmed result or metric to ground a story", () => {
        expect(isGrounded(SAMPLE_GRAPH, story("s-postmortem"))).toBe(false);
        expect(isGrounded(SAMPLE_GRAPH, story("s-dualwrite"))).toBe(true);
    });

    it("keeps the user's edit when confirming and drops a rejected claim from pending", () => {
        const g = setClaimStatus(SAMPLE_GRAPH, "c7", "confirmed", "  Reduced nightly reconciliation from 3 h to 2 h. ");
        expect(g.claims.find((c) => c.id === "c7")!.text).toBe("Reduced nightly reconciliation from 3 h to 2 h.");
        const r = setClaimStatus(SAMPLE_GRAPH, "c7", "rejected");
        expect(pendingClaims(r).map((c) => c.id)).not.toContain("c7");
    });

    it("counts only grounded stories with accepted mappings toward coverage", () => {
        expect(coverageOf(SAMPLE_GRAPH, "alp-have-backbone-disagree-and-commit")).toBe("thin");
        expect(coverageOf(SAMPLE_GRAPH, "alp-dive-deep")).toBe("gap");
        const g = setClaimStatus(SAMPLE_GRAPH, "c7", "confirmed");
        expect(coverageOf(g, "alp-dive-deep")).toBe("thin");
        expect(coverageOf(SAMPLE_GRAPH, "alp-deliver-results")).toBe("thin");
        expect(coverageOf(acceptMapping(SAMPLE_GRAPH, "s-managers", "alp-deliver-results"), "alp-deliver-results")).toBe("covered");
    });

    it("derives a mission checklist from pending facts, gaps and stale rehearsal", () => {
        const plan = missionPlan(SAMPLE_GRAPH, SAMPLE_GRAPH.missions[0], SAMPLE_TODAY);
        expect(plan.daysLeft).toBe(14);
        expect(plan.total).toBe(6);
        expect(plan.steps[0]).toMatchObject({ id: "confirm", done: false });
        expect(plan.steps.some((s) => s.id === "gap-alp-dive-deep")).toBe(true);
        expect(plan.steps.at(-1)!.id).toBe("rehearse");
    });

    it("evidences an Inside-lens criterion only with confirmed claims", () => {
        expect(evidenceFor(SAMPLE_GRAPH, "l-ops").map((c) => c.id)).toEqual(["c3"]);
    });

    it("finds neighbours across the three layers", () => {
        const n = neighbours(SAMPLE_GRAPH, "s-dualwrite");
        expect([...n].sort()).toEqual(["alp-deliver-results", "alp-have-backbone-disagree-and-commit", "googleyness-leadership-without-authority", "s-dualwrite", "x-migration"].sort());
        expect(neighbours(SAMPLE_GRAPH, "x-intern").has("alp-customer-obsession")).toBe(true);
    });

    it("states a story's result only from its confirmed result and metric facts", () => {
        const recon = (g: typeof SAMPLE_GRAPH) => g.stories.find((s) => s.id === "s-recon")!;
        expect(resultOf(SAMPLE_GRAPH, recon(SAMPLE_GRAPH))).toBeNull();
        const g = setClaimStatus(SAMPLE_GRAPH, "c7", "confirmed", "Reduced nightly reconciliation from 3 h to 2 h.");
        expect(resultOf(g, recon(g))).toBe("Reduced nightly reconciliation from 3 h to 2 h.");
        expect(resultOf(setClaimStatus(SAMPLE_GRAPH, "c7", "rejected"), recon(SAMPLE_GRAPH))).toBeNull();
    });

    it("marks every story using a corrected fact stale without rewriting it, until the user reviews it", () => {
        const g = correctClaim(SAMPLE_GRAPH, "c4", "Led the ledger migration's dual-write design.");
        const before = SAMPLE_GRAPH.stories.filter((s) => s.claimIds.includes("c4"));
        expect(staleStories(SAMPLE_GRAPH)).toEqual([]);
        expect(staleStories(g).map((s) => s.id)).toEqual(before.map((s) => s.id));
        expect(g.stories).toEqual(SAMPLE_GRAPH.stories);
        expect(correctClaim(SAMPLE_GRAPH, "c4", "  ")).toEqual(SAMPLE_GRAPH);
        const reviewed = markReviewed(g, before[0].id);
        expect(staleStories(reviewed).map((s) => s.id)).toEqual(before.slice(1).map((s) => s.id));
    });

    it("keeps the mission's confirm step open while a debrief fact waits, even if no story uses it", () => {
        const mission = SAMPLE_GRAPH.missions[0];
        const g = { ...SAMPLE_GRAPH, claims: [...SAMPLE_GRAPH.claims, { id: "c-new", experienceId: "x-payments", kind: "result" as const, text: "x", status: "suggested" as const, provenance: "debrief" as const }] };
        const plan = missionPlan(g, mission, SAMPLE_TODAY);
        expect(plan.pending.map((c) => c.id)).toContain("c-new");
        expect(plan.steps.find((s) => s.id === "confirm")!.done).toBe(false);
    });

    it("does not show a corrected action fact as the story until the story is reviewed", () => {
        const g = { ...SAMPLE_GRAPH, stories: SAMPLE_GRAPH.stories.map((s) => (s.claimIds.includes("c1") ? { ...s, action: "" } : s)) };
        const before = actionOf(g, g.stories.find((s) => s.claimIds.includes("c1"))!);
        expect(before).toContain("I paged the database team");
        const corrected = correctClaim(g, "c1", "I paged the database team and rolled back the pool change.");
        expect(actionOf(corrected, corrected.stories.find((s) => s.claimIds.includes("c1"))!) ?? "").not.toContain("rolled back the pool change");
        const reviewed = markReviewed(corrected, corrected.stories.find((s) => s.claimIds.includes("c1"))!.id);
        expect(actionOf(reviewed, reviewed.stories.find((s) => s.claimIds.includes("c1"))!)).toContain("rolled back the pool change");
    });

    it("does not show a corrected result fact as the story's result until the story is reviewed", () => {
        const g = setClaimStatus(SAMPLE_GRAPH, "c2", "confirmed");
        const story = (x: typeof g) => x.stories.find((s) => s.id === "s-rollback")!;
        const before = resultOf(g, story(g));
        expect(before).not.toBeNull();
        const corrected = correctClaim(g, "c2", "A corrected fictional outcome.");
        expect(resultOf(corrected, story(corrected)) ?? "").not.toContain("corrected fictional");
        const reviewed = markReviewed(corrected, "s-rollback");
        expect(resultOf(reviewed, story(reviewed))).toContain("A corrected fictional outcome.");
    });

    it("drops a story from coverage while it awaits review after a correction, and restores it once reviewed", () => {
        const g = SAMPLE_GRAPH;
        const cid = g.competencies.map((c) => c.id).find((id) => storiesFor(g, id).length > 0)!;
        const story = storiesFor(g, cid)[0];
        const fact = story.claimIds[0];
        const before = storiesFor(g, cid).length;
        const corrected = correctClaim(g, fact, `${g.claims.find((c) => c.id === fact)!.text} (corrected)`);
        const stillCounting = storiesFor(corrected, cid);
        expect(stillCounting.map((s) => s.id)).not.toContain(story.id);
        expect(stillCounting.length).toBe(before - storiesFor(g, cid).filter((s) => s.claimIds.includes(fact)).length);
        expect(coverageOf(corrected, cid)).toBe(stillCounting.length >= 2 ? "covered" : stillCounting.length === 1 ? "thin" : "gap");
        const reviewed = staleStories(corrected).reduce((acc, s) => markReviewed(acc, s.id), corrected);
        expect(storiesFor(reviewed, cid).length).toBe(before);
        expect(coverageOf(reviewed, cid)).toBe(coverageOf(g, cid));
    });

    it("edits a story's own wording without touching its facts, pins or P7 link", () => {
        const before = SAMPLE_GRAPH.stories.find((s) => s.id === "s-rollback")!;
        const g = editStory(SAMPLE_GRAPH, "s-rollback", { title: "Rollback call", situation: "New situation.", action: "New action." });
        const after = g.stories.find((s) => s.id === "s-rollback")!;
        expect(after).toEqual({ ...before, title: "Rollback call", situation: "New situation.", action: "New action." });
        expect(g.claims).toBe(SAMPLE_GRAPH.claims);
    });

    it("keeps an existing P7 story's row and answers unchanged through confirm, correct and review", () => {
        const p7 = SAMPLE_GRAPH.stories.find((s) => s.p7)!;
        let g = setClaimStatus(SAMPLE_GRAPH, "c2", "confirmed");
        g = correctClaim(g, "c2", "A corrected fictional outcome.");
        g = markReviewed(g, p7.id);
        const after = g.stories.find((s) => s.id === p7.id)!;
        // toEqual ignores the undefined pins; everything else on the P7 row must be byte-for-byte unchanged.
        expect({ ...after, claimVersions: undefined }).toEqual(p7);
    });
});
