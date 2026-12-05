import { describe, expect, it } from "vitest";
import { acceptMapping, isGrounded, setClaimStatus, storiesFor } from "./derive";
import { applyCapture, fakeCaptureProvider, sentences } from "./fake-provider";
import { SAMPLE_GRAPH } from "./fixture";

const TEXT = "I owned the on-call rotation for the ledger service. We rolled back the bad deploy within hours. Cut paging alerts by 40% over a quarter.";

describe("offline capture provider", () => {
    it("is offline and suggests only the user's own sentences, unchanged", () => {
        expect(fakeCaptureProvider.kind).toBe("offline-fake");
        const s = fakeCaptureProvider.suggest({ experienceId: "x-outage", text: TEXT, confidential: false, seed: "t" });
        expect(s.claims.map((c) => c.text)).toEqual(sentences(TEXT));
        expect(s.claims.every((c) => c.status === "suggested" && c.provenance === "ai_capture")).toBe(true);
        expect(s.claims.map((c) => c.kind)).toEqual(["action", "action", "metric"]);
        expect(s.mappings.every((m) => !m.accepted)).toBe(true);
    });

    it("marks every suggestion confidential when the user says so", () => {
        const s = fakeCaptureProvider.suggest({ experienceId: "x-outage", text: TEXT, confidential: true, seed: "t" });
        expect(s.claims.every((c) => c.sensitivity === "confidential")).toBe(true);
    });

    it("changes coverage only after the user confirms the facts and accepts a mapping", () => {
        const s = fakeCaptureProvider.suggest({ experienceId: "x-outage", text: TEXT, confidential: false, seed: "t" });
        let g = applyCapture(SAMPLE_GRAPH, s);
        const before = storiesFor(SAMPLE_GRAPH, "alp-ownership").length;
        expect(storiesFor(g, "alp-ownership").length).toBe(before);
        for (const c of s.claims) g = setClaimStatus(g, c.id, "confirmed");
        expect(isGrounded(g, g.stories.at(-1)!)).toBe(true);
        expect(storiesFor(g, "alp-ownership").length).toBe(before);
        g = acceptMapping(g, s.story!.id, "alp-ownership");
        expect(storiesFor(g, "alp-ownership").length).toBe(before + 1);
    });

    it("suggests nothing from empty input", () => {
        expect(fakeCaptureProvider.suggest({ experienceId: "x-outage", text: "  ", confidential: false, seed: "t" })).toEqual({ claims: [], story: null, mappings: [] });
    });

    it("treats a year as a date, keeps short sentences and copies no wording into the draft story", () => {
        const s = fakeCaptureProvider.suggest({ experienceId: "x-outage", text: "I led the migration in 2023. We won.", confidential: false, seed: "t" });
        expect(s.claims.map((c) => [c.text, c.kind])).toEqual([["I led the migration in 2023.", "action"], ["We won.", "result"]]);
        expect(s.story!.action).toBe("");
        expect(s.story!.title).toBe("Draft story from your capture");
    });

    it("lets a captured story ground once a rejected suggestion is dropped", () => {
        const s = fakeCaptureProvider.suggest({ experienceId: "x-outage", text: TEXT, confidential: false, seed: "t" });
        let g = applyCapture(SAMPLE_GRAPH, s);
        g = setClaimStatus(g, s.claims[0].id, "rejected");
        for (const c of s.claims.slice(1)) g = setClaimStatus(g, c.id, "confirmed");
        expect(isGrounded(g, g.stories.at(-1)!)).toBe(true);
    });

    it("tells dates from counts", () => {
        const text = "We handled 2000 requests per minute. I led the migration in 2023. Joined the team in March 2022. I ran it 2021-2023.";
        const s = fakeCaptureProvider.suggest({ experienceId: "x-outage", text, confidential: false, seed: "t" });
        expect(s.claims.map((c) => c.kind)).toEqual(["metric", "action", "responsibility", "action"]);
        const more = fakeCaptureProvider.suggest({
            experienceId: "x-outage",
            text: "I took ownership in 2023 and redesigned our deployment process. I passed on the customer's suggestion.",
            confidential: false,
            seed: "u",
        });
        expect(more.claims.map((c) => c.kind)).toEqual(["action", "action"]);
    });

    it("lets the user decide whether a fact is an outcome, whatever the guess", () => {
        const s = fakeCaptureProvider.suggest({ experienceId: "x-outage", text: "I spoke at Black Hat 2023. I passed the security audit.", confidential: false, seed: "k" });
        let g = applyCapture(SAMPLE_GRAPH, s);
        g = setClaimStatus(g, s.claims[0].id, "confirmed", undefined, "action");
        g = setClaimStatus(g, s.claims[1].id, "confirmed", undefined, "result");
        expect(g.claims.filter((c) => s.claims.some((x) => x.id === c.id)).map((c) => c.kind)).toEqual(["action", "result"]);
        expect(isGrounded(g, g.stories.at(-1)!)).toBe(true);
    });
});
