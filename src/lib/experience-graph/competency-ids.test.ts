import { describe, expect, it } from "vitest";
import { COLLECTIONS } from "@/lib/prep/collections";
import { SAMPLE_GRAPH } from "./fixture";

/** Amazon and Google competency IDs are the stable question-ID stem of a registry group; the label is its exact title. */
const REGISTRY = new Map(
    COLLECTIONS.flatMap(({ groups }) => Object.values(groups).flat()).map((g) => [g.questions[0].replace(/-\d+$/, ""), g.title]),
);

describe("competency identifiers", () => {
    it("match a P7 registry group stem and title for every Amazon and Google competency", () => {
        const company = SAMPLE_GRAPH.competencies.filter((c) => c.framework !== "general");
        expect(company.length).toBeGreaterThan(0);
        for (const c of company) expect([c.id, REGISTRY.get(c.id)]).toEqual([c.id, c.label]);
    });

    it("keeps every mapping and mission on a known competency", () => {
        const known = new Set(SAMPLE_GRAPH.competencies.map((c) => c.id));
        for (const id of [...SAMPLE_GRAPH.mappings.map((m) => m.competencyId), ...SAMPLE_GRAPH.missions.flatMap((m) => m.competencyIds)]) expect(known).toContain(id);
    });
});
