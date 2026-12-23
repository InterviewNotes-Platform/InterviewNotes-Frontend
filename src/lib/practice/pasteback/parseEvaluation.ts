/**
 * Free paste-back evaluation parser — the non-visual slice of the P9 paste-back contract
 * (specs technical-practice/free-paste-back-contract.md, contract IDs P9-C-FPB-*, format
 * `interviewnotes.system-design.evaluation.v1`). Pure deterministic logic: no provider calls, no
 * server writes, no visual concerns. Behind default-off NEXT_PUBLIC_PRACTICE_PASTEBACK_ENABLED at
 * the storage layer; the parser itself is pure and never gated because it cannot act on anything.
 */

export const PASTEBACK_REPLY_FORMAT = "interviewnotes.system-design.evaluation.v1";
export const COPY_PROMPT_VERSION = "interviewnotes.system-design.copy-prompt.v1";
export const OPEN_SENTINEL = "INTERVIEWNOTES_EVALUATION_V1";
export const CLOSE_SENTINEL = "END_INTERVIEWNOTES_EVALUATION_V1";
export const PROMPT_SENTINEL = "[INTERVIEWNOTES_SYSTEM_DESIGN_PROMPT_V1]";
/** PROPOSED bound (contract §3.3, not owner-approved): pasted input above this is rejected whole. */
export const PASTE_INPUT_CAP_UNITS = 32000;
/** Contract string bound: each strict/fallback entry is at most 500 UTF-16 code units. */
export const ENTRY_CAP_UNITS = 500;
/** Contract section bound: at most five kept entries per section. */
export const SECTION_ENTRY_LIMIT = 5;

export interface EvaluationSections {
    strengths: string[];
    gaps: string[];
    next_steps: string[];
}

export type PastebackParseResult =
    | { status: "rejected-prompt" }
    | { status: "rejected-too-large" }
    | ({ status: "strict" } & EvaluationSections & { remaining_text: string })
    | ({ status: "fallback" } & EvaluationSections & { remaining_text: string });

const HEADING_PATTERN = /^(?:#{1,6} |(?:[-*+]|[0-9]+[.)]) )?(?:strengths|gaps|next steps|next_steps):?$/i;
const LIST_MARKER_PATTERN = /^(?:[-*+]|[0-9]+[.)]) /;

type SectionName = "strengths" | "gaps" | "next_steps";

function sectionOfHeading(trimmedLine: string): SectionName | null {
    if (!HEADING_PATTERN.test(trimmedLine)) return null;
    const stripped = trimmedLine.replace(/^(?:#{1,6} |(?:[-*+]|[0-9]+[.)]) )?/, "").replace(/:?$/, "").toLowerCase();
    if (stripped === "strengths") return "strengths";
    if (stripped === "gaps") return "gaps";
    return "next_steps";
}

function splitLines(text: string): string[] {
    return text.split("\n");
}

interface Candidate {
    openIndex: number;
    closeIndex: number;
    content: string;
}

/** Finite-state line scan (contract §3.1): nested openings reset the malformed candidate, an
    unclosed candidate never completes implicitly, scanning resumes outside after any close. */
function scanCandidates(lines: string[]): Candidate[] {
    const candidates: Candidate[] = [];
    let openIndex: number | null = null;
    let contentLines: string[] = [];
    for (let index = 0; index < lines.length; index += 1) {
        const trimmed = lines[index].trim();
        if (openIndex === null) {
            if (trimmed === OPEN_SENTINEL) {
                openIndex = index;
                contentLines = [];
            }
            continue;
        }
        if (trimmed === OPEN_SENTINEL) {
            openIndex = index;
            contentLines = [];
            continue;
        }
        if (trimmed === CLOSE_SENTINEL) {
            candidates.push({ openIndex, closeIndex: index, content: contentLines.join("\n") });
            openIndex = null;
            contentLines = [];
            continue;
        }
        contentLines.push(lines[index]);
    }
    return candidates;
}

function validStrictObject(content: string): EvaluationSections | null {
    let parsed: unknown;
    try {
        parsed = JSON.parse(content);
    } catch {
        return null;
    }
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return null;
    const keys = Object.keys(parsed).sort();
    if (keys.length !== 4 || keys[0] !== "format" || keys[1] !== "gaps" || keys[2] !== "next_steps" || keys[3] !== "strengths") return null;
    const record = parsed as Record<string, unknown>;
    if (record.format !== PASTEBACK_REPLY_FORMAT) return null;
    const sections: EvaluationSections = { strengths: [], gaps: [], next_steps: [] };
    for (const name of ["strengths", "gaps", "next_steps"] as const) {
        const value = record[name];
        if (!Array.isArray(value) || value.length > SECTION_ENTRY_LIMIT) return null;
        const entries: string[] = [];
        for (const entry of value) {
            if (typeof entry !== "string") return null;
            // Measured BEFORE trimming (contract §3.1); empty-after-trim strings are invalid.
            if (entry.length > ENTRY_CAP_UNITS) return null;
            if (entry.trim().length < 1) return null;
            entries.push(entry);
        }
        sections[name] = entries;
    }
    return sections;
}

/** Strict remaining_text (contract §3.1): remove the selected block's opening-through-closing line
    span, concatenate preceding and following text in original order with one newline when both are
    nonempty, then trim outer whitespace. Malformed and additional blocks remain. */
function strictRemainingText(lines: string[], selected: Candidate): string {
    const before = lines.slice(0, selected.openIndex).join("\n").trim();
    const after = lines.slice(selected.closeIndex + 1).join("\n").trim();
    if (before && after) return `${before}\n${after}`.trim();
    return (before || after).trim();
}

interface FallbackEntry {
    text: string;
    lineIndexes: number[];
}

/** Deterministic off-format fallback (contract §3.4). Never invents structure, never truncates. */
function fallbackParse(paste: string): EvaluationSections & { remaining_text: string } {
    // Step 1: trim outer whitespace, then collapse runs of three or more blank lines to one blank line.
    const trimmedPaste = paste.trim();
    const rawLines = splitLines(trimmedPaste);
    const tidiedLines: string[] = [];
    let blankRun = 0;
    for (const line of rawLines) {
        if (line.trim().length < 1) {
            blankRun += 1;
            if (blankRun < 3) tidiedLines.push(line);
            else if (blankRun === 3) {
                // A run of three or more collapses to exactly one blank line total.
                while (tidiedLines.length > 0 && tidiedLines[tidiedLines.length - 1].trim().length < 1) tidiedLines.pop();
                tidiedLines.push("");
            }
        } else {
            blankRun = 0;
            tidiedLines.push(line);
        }
    }

    // Steps 2-3: recognized headings assign lines to sections; entries close on blank lines, list
    // markers or the next heading. Track exactly which line indexes each entry consumes.
    const entries: Record<SectionName, FallbackEntry[]> = { strengths: [], gaps: [], next_steps: [] };
    const headingLineIndexes = new Set<number>();
    let currentSection: SectionName | null = null;
    let openEntry: { lines: string[]; lineIndexes: number[] } | null = null;
    const closeEntry = () => {
        if (openEntry && currentSection) {
            entries[currentSection].push({ text: openEntry.lines.join("\n").trim(), lineIndexes: [...openEntry.lineIndexes] });
        }
        openEntry = null;
    };
    tidiedLines.forEach((line, index) => {
        const trimmed = line.trim();
        const section = sectionOfHeading(trimmed);
        if (section) {
            closeEntry();
            currentSection = section;
            headingLineIndexes.add(index);
            return;
        }
        if (!currentSection) return;
        if (trimmed.length < 1) {
            closeEntry();
            return;
        }
        const marker = line.match(LIST_MARKER_PATTERN);
        if (marker) {
            closeEntry();
            openEntry = { lines: [line.slice(marker[0].length)], lineIndexes: [index] };
            return;
        }
        if (openEntry) {
            openEntry.lines.push(line);
            openEntry.lineIndexes.push(index);
        } else {
            openEntry = { lines: [line], lineIndexes: [index] };
        }
    });
    closeEntry();

    // Step 4: eligibility — nonempty after trimming, at most 500 UTF-16 code units after marker
    // stripping and trimming; keep the first five eligible per section, in paste order.
    const kept: EvaluationSections = { strengths: [], gaps: [], next_steps: [] };
    const keptLineIndexes = new Set<number>();
    for (const name of ["strengths", "gaps", "next_steps"] as const) {
        let keptCount = 0;
        for (const entry of entries[name]) {
            if (keptCount >= SECTION_ENTRY_LIMIT) break;
            const text = entry.text;
            if (text.length < 1 || text.length > ENTRY_CAP_UNITS) continue;
            kept[name].push(text);
            keptCount += 1;
            for (const lineIndex of entry.lineIndexes) keptLineIndexes.add(lineIndex);
        }
    }

    // Step 5: original-reply portion — every line that is neither a recognized heading line nor a
    // line of a kept entry, exactly in paste order, blanks collapsed and outer-trimmed.
    const totalKept = kept.strengths.length + kept.gaps.length + kept.next_steps.length;
    let remaining: string;
    if (totalKept === 0) {
        // Step 6: no recognized heading yields a kept entry — the whole tidied paste, headings included.
        remaining = tidiedLines.join("\n");
    } else {
        const retained = tidiedLines.filter((_, index) => !headingLineIndexes.has(index) && !keptLineIndexes.has(index));
        const collapsed: string[] = [];
        let retainedBlankRun = 0;
        for (const line of retained) {
            if (line.trim().length < 1) {
                retainedBlankRun += 1;
                if (retainedBlankRun < 3) collapsed.push(line);
                else if (retainedBlankRun === 3) {
                    while (collapsed.length > 0 && collapsed[collapsed.length - 1].trim().length < 1) collapsed.pop();
                    collapsed.push("");
                }
            } else {
                retainedBlankRun = 0;
                collapsed.push(line);
            }
        }
        remaining = collapsed.join("\n");
    }

    return { ...kept, remaining_text: remaining.trim() };
}

/** Parse one pasted reply exactly per the contract: whole-paste rejections first, then the strict
    finite-state scan, then the deterministic fallback. Never repairs, never invents, never scores. */
export function parsePastebackEvaluation(paste: string): PastebackParseResult {
    if (paste.length > PASTE_INPUT_CAP_UNITS) return { status: "rejected-too-large" };
    const lines = splitLines(paste);
    if (lines.some((line) => line.trim() === PROMPT_SENTINEL)) return { status: "rejected-prompt" };

    const candidates = scanCandidates(lines);
    for (const candidate of candidates) {
        const sections = validStrictObject(candidate.content);
        if (sections) {
            return { status: "strict", ...sections, remaining_text: strictRemainingText(lines, candidate) };
        }
    }

    return { status: "fallback", ...fallbackParse(paste) };
}
