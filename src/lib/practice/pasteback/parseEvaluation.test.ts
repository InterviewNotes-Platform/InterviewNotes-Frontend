import { describe, expect, it } from "vitest";
import { parsePastebackEvaluation, PASTE_INPUT_CAP_UNITS } from "./parseEvaluation";

const FORMAT = "interviewnotes.system-design.evaluation.v1";

function strictBlock(body: object | string, open = "INTERVIEWNOTES_EVALUATION_V1", close = "END_INTERVIEWNOTES_EVALUATION_V1"): string {
    return [open, typeof body === "string" ? body : JSON.stringify(body, null, 2), close].join("\n");
}

function validObject(overrides: Record<string, unknown> = {}): Record<string, unknown> {
    return { format: FORMAT, strengths: ["clear decomposition"], gaps: ["no back-of-envelope sizing"], next_steps: ["add capacity reasoning", "review caching"], ...overrides };
}

describe("strict parsing (contract §3.1)", () => {
    it("parses a valid block with surrounding chat prose, preserving next_steps order exactly", () => {
        const paste = ["Here is my evaluation of the answer.", "", strictBlock(validObject({ next_steps: ["first most important", "second", "third"] })), "", "Hope this helps!"].join("\n");
        const result = parsePastebackEvaluation(paste);
        expect(result.status).toBe("strict");
        if (result.status !== "strict") return;
        expect(result.strengths).toEqual(["clear decomposition"]);
        expect(result.next_steps).toEqual(["first most important", "second", "third"]);
        expect(result.remaining_text).toBe("Here is my evaluation of the answer.\nHope this helps!");
    });
    it("rejects strict objects with a missing, extra or renamed key", () => {
        for (const broken of [
            { format: FORMAT, strengths: [], gaps: [] },
            { ...validObject(), extra: true },
            { format: FORMAT, strengths: [], gaps: [], nextsteps: [] },
        ]) {
            expect(parsePastebackEvaluation(strictBlock(broken)).status).toBe("fallback");
        }
    });
    it("rejects a wrong or versioned-away format string", () => {
        expect(parsePastebackEvaluation(strictBlock(validObject({ format: "interviewnotes.system-design.evaluation.v2" }))).status).toBe("fallback");
        expect(parsePastebackEvaluation(strictBlock(validObject({ format: "other" }))).status).toBe("fallback");
    });
    it("keeps the first five eligible strict strings and excludes the sixth whole into remaining_text", () => {
        const six = { ...validObject(), strengths: ["a", "b", "c", "d", "e", "f"] };
        const result = parsePastebackEvaluation(strictBlock(six));
        expect(result.status).toBe("strict");
        if (result.status !== "strict") return;
        expect(result.strengths).toEqual(["a", "b", "c", "d", "e"]);
        expect(result.remaining_text).toBe("f");
    });
    it("excludes a strict string over 500 UTF-16 code units whole, without hiding the rest", () => {
        const over = "x".repeat(501);
        const result = parsePastebackEvaluation(strictBlock(validObject({ gaps: [over, "short gap"] })));
        expect(result.status).toBe("strict");
        if (result.status !== "strict") return;
        expect(result.gaps).toEqual(["short gap"]);
        expect(result.remaining_text).toBe(over);
        // Measured before trimming: padding past the bound excludes even when the trimmed text fits.
        const padded = ` ${"x".repeat(500)}`;
        const paddedResult = parsePastebackEvaluation(strictBlock(validObject({ gaps: [padded] })));
        if (paddedResult.status !== "strict") throw new Error("expected strict");
        expect(paddedResult.gaps).toEqual([]);
        expect(paddedResult.remaining_text).toBe(padded);
        const exact = "x".repeat(500);
        const exactResult = parsePastebackEvaluation(strictBlock(validObject({ gaps: [exact] })));
        if (exactResult.status !== "strict") throw new Error("expected strict");
        expect(exactResult.gaps).toEqual([exact]);
    });
    it("keeps later eligible strings when an over-limit string precedes them", () => {
        const over = "y".repeat(501);
        const result = parsePastebackEvaluation(strictBlock(validObject({ strengths: [over, "one", "two", "three", "four", "five"] })));
        if (result.status !== "strict") throw new Error("expected strict");
        expect(result.strengths).toEqual(["one", "two", "three", "four", "five"]);
        expect(result.remaining_text).toBe(over);
    });
    it("drops empty-after-trimming strict strings without excluding them as text", () => {
        const result = parsePastebackEvaluation(strictBlock(validObject({ strengths: ["   ", "real"] })));
        if (result.status !== "strict") throw new Error("expected strict");
        expect(result.strengths).toEqual(["real"]);
        expect(result.remaining_text).toBe("");
    });
    it("excluded strict strings append after the block-removed remaining text in section order", () => {
        const paste = ["chat prose", strictBlock(validObject({ strengths: ["a", "b", "c", "d", "e", "sixth strength"], gaps: ["x".repeat(501)] }))].join("\n");
        const result = parsePastebackEvaluation(paste);
        if (result.status !== "strict") throw new Error("expected strict");
        expect(result.remaining_text).toBe(["chat prose", "sixth strength", "x".repeat(501)].join("\n"));
    });
    it("accepts empty arrays when there is no useful item", () => {
        expect(parsePastebackEvaluation(strictBlock(validObject({ gaps: [], next_steps: [] }))).status).toBe("strict");
    });
    it("parses the optional summary and reads a no-summary object as backward-compatible", () => {
        const withSummary = parsePastebackEvaluation(strictBlock(validObject({ summary: "A solid answer overall." })));
        if (withSummary.status !== "strict") throw new Error("expected strict");
        expect(withSummary.summary).toBe("A solid answer overall.");
        const without = parsePastebackEvaluation(strictBlock(validObject()));
        if (without.status !== "strict") throw new Error("expected strict");
        expect(without.summary).toBeNull();
    });
    it("rejects a non-string summary or a renamed key as strict", () => {
        expect(parsePastebackEvaluation(strictBlock(validObject({ summary: ["not a string"] }))).status).toBe("fallback");
        expect(parsePastebackEvaluation(strictBlock({ ...validObject(), summmary: "typo" })).status).toBe("fallback");
    });
    it("excludes an ineligible summary whole before the section strings", () => {
        const over = "s".repeat(501);
        const result = parsePastebackEvaluation(strictBlock(validObject({ summary: over, strengths: ["a", "b", "c", "d", "e", "sixth"] })));
        if (result.status !== "strict") throw new Error("expected strict");
        expect(result.summary).toBeNull();
        expect(result.remaining_text).toBe([over, "sixth"].join("\n"));
    });
});

describe("finite-state scanning (contract §3.1 rules 1-6)", () => {
    it("skips an invalid closed block and selects a later valid block", () => {
        const paste = [strictBlock({ wrong: true }), "middle prose", strictBlock(validObject())].join("\n");
        const result = parsePastebackEvaluation(paste);
        expect(result.status).toBe("strict");
    });
    it("a nested opening resets the malformed candidate and starts a new one", () => {
        const paste = ["INTERVIEWNOTES_EVALUATION_V1", "{broken", "INTERVIEWNOTES_EVALUATION_V1", JSON.stringify(validObject()), "END_INTERVIEWNOTES_EVALUATION_V1"].join("\n");
        expect(parsePastebackEvaluation(paste).status).toBe("strict");
    });
    it("an unclosed trailing candidate never completes implicitly and stays in remaining_text", () => {
        const paste = [strictBlock(validObject()), "INTERVIEWNOTES_EVALUATION_V1", "{ \"format\": \"" + FORMAT + "\", trailing"].join("\n");
        const result = parsePastebackEvaluation(paste);
        expect(result.status).toBe("strict");
        if (result.status !== "strict") return;
        expect(result.remaining_text).toContain("trailing");
    });
    it("an unclosed candidate with no valid block anywhere falls back", () => {
        const paste = ["some prose", "INTERVIEWNOTES_EVALUATION_V1", JSON.stringify(validObject())].join("\n");
        expect(parsePastebackEvaluation(paste).status).toBe("fallback");
    });
    it("sentinel lines must be the whole trimmed line, not a substring", () => {
        const paste = ["xxINTERVIEWNOTES_EVALUATION_V1", JSON.stringify(validObject()), "END_INTERVIEWNOTES_EVALUATION_V1"].join("\n");
        expect(parsePastebackEvaluation(paste).status).toBe("fallback");
        const spaced = ["  INTERVIEWNOTES_EVALUATION_V1  ", JSON.stringify(validObject()), "  END_INTERVIEWNOTES_EVALUATION_V1 "].join("\n");
        expect(parsePastebackEvaluation(spaced).status).toBe("strict");
    });
    it("strict remaining_text removes exactly the selected block and keeps malformed or extra blocks", () => {
        const paste = ["before", strictBlock(validObject()), "after", "INTERVIEWNOTES_EVALUATION_V1", "unclosed tail"].join("\n");
        const result = parsePastebackEvaluation(paste);
        if (result.status !== "strict") throw new Error("expected strict");
        expect(result.remaining_text).toBe("before\nafter\nINTERVIEWNOTES_EVALUATION_V1\nunclosed tail");
    });
    it("prefers a later valid block with nothing to exclude over an earlier one with exclusions", () => {
        const over = "x".repeat(501);
        const earlier = strictBlock(validObject({ gaps: [over] }));
        const later = strictBlock(validObject({ gaps: ["clean gap"] }));
        const result = parsePastebackEvaluation([earlier, later].join("\n"));
        if (result.status !== "strict") throw new Error("expected strict");
        expect(result.gaps).toEqual(["clean gap"]);
        // The unselected earlier block stays visible in remaining_text, sentinels and all.
        expect(result.remaining_text).toContain(over);
        expect(result.remaining_text).toContain("INTERVIEWNOTES_EVALUATION_V1");
    });
    it("selects the first valid block when both carry exclusions", () => {
        const first = strictBlock(validObject({ strengths: ["a", "b", "c", "d", "e", "first-sixth"] }));
        const second = strictBlock(validObject({ strengths: ["a", "b", "c", "d", "e", "second-sixth"] }));
        const result = parsePastebackEvaluation([first, second].join("\n"));
        if (result.status !== "strict") throw new Error("expected strict");
        expect(result.remaining_text).toContain("first-sixth");
        expect(result.remaining_text).toContain("END_INTERVIEWNOTES_EVALUATION_V1");
    });
    it("a bare closing sentinel outside a block is ordinary text", () => {
        const paste = ["END_INTERVIEWNOTES_EVALUATION_V1", strictBlock(validObject())].join("\n");
        const result = parsePastebackEvaluation(paste);
        expect(result.status).toBe("strict");
        if (result.status !== "strict") return;
        expect(result.remaining_text).toBe("END_INTERVIEWNOTES_EVALUATION_V1");
    });
});

describe("paste rejection (contract §3.3)", () => {
    it("rejects input one code unit over the cap whole, and handles input exactly at the cap", () => {
        expect(parsePastebackEvaluation("x".repeat(PASTE_INPUT_CAP_UNITS + 1)).status).toBe("rejected-too-large");
        expect(parsePastebackEvaluation("x".repeat(PASTE_INPUT_CAP_UNITS)).status).not.toBe("rejected-too-large");
    });
    it("rejects a paste containing the copy-prompt sentinel line as the prompt, not a reply", () => {
        const paste = ["[INTERVIEWNOTES_SYSTEM_DESIGN_PROMPT_V1]", "instructions text", strictBlock(validObject())].join("\n");
        expect(parsePastebackEvaluation(paste).status).toBe("rejected-prompt");
    });
    it("treats the closing prompt sentinel as ordinary untrusted text", () => {
        const paste = ["[/INTERVIEWNOTES_SYSTEM_DESIGN_PROMPT_V1]", strictBlock(validObject())].join("\n");
        expect(parsePastebackEvaluation(paste).status).toBe("strict");
    });
});

describe("deterministic fallback (contract §3.4)", () => {
    it("parses canonical heading replies with list entries across all three sections", () => {
        const paste = ["Strengths", "- clear scope framing", "- good data model", "", "Gaps:", "* no capacity estimate", "", "Next steps", "1. add sizing", "2. review caching"].join("\n");
        const result = parsePastebackEvaluation(paste);
        expect(result.status).toBe("fallback");
        if (result.status !== "fallback") return;
        expect(result.strengths).toEqual(["clear scope framing", "good data model"]);
        expect(result.gaps).toEqual(["no capacity estimate"]);
        expect(result.next_steps).toEqual(["add sizing", "review caching"]);
        expect(result.remaining_text).toBe("");
    });
    it("recognizes markdown-headed variants and case-insensitive headings", () => {
        const paste = ["## STRENGTHS", "- solid framing", "## Next Steps:", "- practice more"].join("\n");
        const result = parsePastebackEvaluation(paste);
        if (result.status !== "fallback") throw new Error("expected fallback");
        expect(result.strengths).toEqual(["solid framing"]);
        expect(result.next_steps).toEqual(["practice more"]);
    });
    it("joins continuation lines into one entry and closes entries at blank lines", () => {
        const paste = ["Strengths", "- first line", "continuation detail", "", "- second entry"].join("\n");
        const result = parsePastebackEvaluation(paste);
        if (result.status !== "fallback") throw new Error("expected fallback");
        expect(result.strengths).toEqual(["first line\ncontinuation detail", "second entry"]);
    });
    it("keeps only the first five eligible entries and keeps the sixth whole in the original-reply portion", () => {
        const entries = ["one", "two", "three", "four", "five", "six"];
        const paste = ["Strengths", ...entries.map((entry) => `- ${entry}`)].join("\n");
        const result = parsePastebackEvaluation(paste);
        if (result.status !== "fallback") throw new Error("expected fallback");
        expect(result.strengths).toEqual(["one", "two", "three", "four", "five"]);
        expect(result.remaining_text).toBe("- six");
    });
    it("omits an over-500-unit entry whole without it occupying a kept position", () => {
        const over = "y".repeat(501);
        const paste = ["Gaps", `- ${over}`, "- short one", "- short two", "- short three", "- short four", "- short five"].join("\n");
        const result = parsePastebackEvaluation(paste);
        if (result.status !== "fallback") throw new Error("expected fallback");
        expect(result.gaps).toEqual(["short one", "short two", "short three", "short four", "short five"]);
        expect(result.remaining_text).toBe(`- ${over}`);
    });
    it("drops marker-only empty entries but retains their marker line in the original-reply portion", () => {
        const paste = ["Strengths", "- ", "", "- real entry"].join("\n");
        const result = parsePastebackEvaluation(paste);
        if (result.status !== "fallback") throw new Error("expected fallback");
        expect(result.strengths).toEqual(["real entry"]);
        expect(result.remaining_text).toBe("-");
    });
    it("retains text before the first recognized heading in the original-reply portion", () => {
        const paste = ["Some opening assessment prose.", "", "Strengths", "- solid framing"].join("\n");
        const result = parsePastebackEvaluation(paste);
        if (result.status !== "fallback") throw new Error("expected fallback");
        expect(result.remaining_text).toBe("Some opening assessment prose.");
    });
    it("returns the whole tidied paste as the original reply when no heading yields a kept entry", () => {
        const paste = "Plain prose with no structure at all.\n\nsecond paragraph";
        const result = parsePastebackEvaluation(paste);
        if (result.status !== "fallback") throw new Error("expected fallback");
        expect(result.strengths).toEqual([]);
        expect(result.remaining_text).toBe(paste);
    });
    it("collapses three or more consecutive blank lines to one blank line but keeps two", () => {
        const paste = "alpha\n\n\n\n\nbeta";
        const result = parsePastebackEvaluation(paste);
        if (result.status !== "fallback") throw new Error("expected fallback");
        expect(result.remaining_text).toBe("alpha\n\nbeta");
        const two = parsePastebackEvaluation("alpha\n\nbeta");
        if (two.status !== "fallback") throw new Error("expected fallback");
        expect(two.remaining_text).toBe("alpha\n\nbeta");
    });
    it("never truncates: an entry of exactly 500 units is eligible", () => {
        const exact = "z".repeat(500);
        const paste = ["Strengths", `- ${exact}`].join("\n");
        const result = parsePastebackEvaluation(paste);
        if (result.status !== "fallback") throw new Error("expected fallback");
        expect(result.strengths).toEqual([exact]);
    });
    it("keeps only the first eligible fallback summary entry", () => {
        const paste = ["Summary", "The answer covers the main ground.", "", "Strengths", "- clear framing"].join("\n");
        const result = parsePastebackEvaluation(paste);
        if (result.status !== "fallback") throw new Error("expected fallback");
        expect(result.summary).toBe("The answer covers the main ground.");
        expect(result.remaining_text).toBe("");
    });
    it("excluded entries before kept entries keep their paste order in the original-reply portion", () => {
        const over = "y".repeat(501);
        const paste = ["intro line", "Strengths", `- ${over}`, "- kept"].join("\n");
        const result = parsePastebackEvaluation(paste);
        if (result.status !== "fallback") throw new Error("expected fallback");
        expect(result.strengths).toEqual(["kept"]);
        expect(result.remaining_text).toBe(`intro line\n- ${over}`);
    });
});
