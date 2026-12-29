/**
 * Free paste-back evaluation parser — the non-visual slice of the P9 paste-back contract
 * (specs technical-practice/free-paste-back-contract.md, contract IDs P9-C-FPB-*, format
 * `interviewnotes.system-design.evaluation.v1`). Pure deterministic logic: no provider calls, no
 * server writes, no visual concerns. Behind default-off NEXT_PUBLIC_PRACTICE_PASTEBACK_ENABLED at
 * the storage layer; the parser itself is pure and never gated because it cannot act on anything.
 */

export const PASTEBACK_REPLY_FORMAT = "interviewnotes.system-design.evaluation.v1";
export const OPEN_SENTINEL = "INTERVIEWNOTES_EVALUATION_V1";
export const CLOSE_SENTINEL = "END_INTERVIEWNOTES_EVALUATION_V1";
export const PROMPT_SENTINEL = "[INTERVIEWNOTES_SYSTEM_DESIGN_PROMPT_V1]";
/** Owner-approved bound (contract §3.3): pasted input above this is rejected whole, never truncated. */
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

/** One strict string's fate under the §3.1 selection rule. */
interface StrictSelection {
    kept: string[];
    excluded: string[];
}

/** Eligible means nonempty after trimming and, measured BEFORE trimming, at most 500 UTF-16 code
    units (contract §3.1). Ineligible nonempty strings are excluded whole into remaining_text —
    never truncated, split or merged, and never occupying a kept position. */
function selectStrictEntries(entries: string[]): StrictSelection {
    const kept: string[] = [];
    const excluded: string[] = [];
    for (const entry of entries) {
        const eligible = entry.trim().length >= 1 && entry.length <= ENTRY_CAP_UNITS;
        if (eligible && kept.length < SECTION_ENTRY_LIMIT) kept.push(entry);
        else if (entry.trim().length >= 1) excluded.push(entry);
    }
    return { kept, excluded };
}

export type PastebackParseResult =
    | { status: "rejected-prompt" }
    | { status: "rejected-too-large" }
    | ({ status: "strict" } & EvaluationSections & { summary: string | null; remaining_text: string })
    | ({ status: "fallback" } & EvaluationSections & { summary: string | null; remaining_text: string });

const HEADING_PATTERN = /^(?:#{1,6} |(?:[-*+]|[0-9]+[.)]) )?(?:summary|strengths|gaps|next steps|next_steps):?$/i;
const LIST_MARKER_PATTERN = /^(?:[-*+]|[0-9]+[.)]) /;

type SectionName = "summary" | "strengths" | "gaps" | "next_steps";

function sectionOfHeading(trimmedLine: string): SectionName | null {
    if (!HEADING_PATTERN.test(trimmedLine)) return null;
    const stripped = trimmedLine.replace(/^(?:#{1,6} |(?:[-*+]|[0-9]+[.)]) )?/, "").replace(/:?$/, "").toLowerCase();
    if (stripped === "summary") return "summary";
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

interface StrictObject {
    summary: string | null;
    strengths: string[];
    gaps: string[];
    next_steps: string[];
}

/** Strict-object validity (contract §3.1): exact keys — the four sections, plus the backward-compatible
    optional `summary` — format exact, summary one string when present, every section an array of only
    strings. Array sizes and string sizes are NOT validity: they are the selection rule, so one long or
    extra string no longer hides the whole structured view. */
function validStrictObject(content: string): StrictObject | null {
    let parsed: unknown;
    try {
        parsed = JSON.parse(content);
    } catch {
        return null;
    }
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return null;
    const keys = Object.keys(parsed).sort();
    const base = ["format", "gaps", "next_steps", "strengths"];
    const withSummary = [...base, "summary"];
    const exactKeys = (wanted: string[]) => keys.length === wanted.length && keys.every((key, index) => key === wanted[index]);
    if (!exactKeys(base) && !exactKeys(withSummary)) return null;
    const record = parsed as Record<string, unknown>;
    if (record.format !== PASTEBACK_REPLY_FORMAT) return null;
    let summary: string | null = null;
    if ("summary" in record) {
        if (typeof record.summary !== "string") return null;
        summary = record.summary;
    }
    const sections: StrictObject = { summary, strengths: [], gaps: [], next_steps: [] };
    for (const name of ["strengths", "gaps", "next_steps"] as const) {
        const value = record[name];
        if (!Array.isArray(value)) return null;
        const entries: string[] = [];
        for (const entry of value) {
            if (typeof entry !== "string") return null;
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
function fallbackParse(paste: string): EvaluationSections & { summary: string | null; remaining_text: string } {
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
    const entries: Record<SectionName, FallbackEntry[]> = { summary: [], strengths: [], gaps: [], next_steps: [] };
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
    let keptSummary: string | null = null;
    const keptLineIndexes = new Set<number>();
    const eligible = (text: string) => text.length >= 1 && text.length <= ENTRY_CAP_UNITS;
    for (const entry of entries.summary) {
        if (keptSummary !== null) break;
        if (!eligible(entry.text)) continue;
        keptSummary = entry.text;
        for (const lineIndex of entry.lineIndexes) keptLineIndexes.add(lineIndex);
    }
    for (const name of ["strengths", "gaps", "next_steps"] as const) {
        let keptCount = 0;
        for (const entry of entries[name]) {
            if (keptCount >= SECTION_ENTRY_LIMIT) break;
            if (!eligible(entry.text)) continue;
            kept[name].push(entry.text);
            keptCount += 1;
            for (const lineIndex of entry.lineIndexes) keptLineIndexes.add(lineIndex);
        }
    }

    // Step 5: original-reply portion — every line that is neither a recognized heading line nor a
    // line of a kept entry, exactly in paste order, blanks collapsed and outer-trimmed.
    const totalKept = kept.strengths.length + kept.gaps.length + kept.next_steps.length + (keptSummary !== null ? 1 : 0);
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

    return { summary: keptSummary, ...kept, remaining_text: remaining.trim() };
}

/** Parse one pasted reply exactly per the contract: whole-paste rejections first, then the strict
    finite-state scan, then the deterministic fallback. Never repairs, never invents, never scores. */
export function parsePastebackEvaluation(paste: string): PastebackParseResult {
    if (paste.length > PASTE_INPUT_CAP_UNITS) return { status: "rejected-too-large" };
    const lines = splitLines(paste);
    if (lines.some((line) => line.trim() === PROMPT_SENTINEL)) return { status: "rejected-prompt" };

    // Scanning rule 6: prefer the first valid block with nothing to exclude (at most five strings per
    // section, every string eligible, summary absent or eligible); when no candidate meets that, use
    // the first valid block. A paste that was a valid strict object before this rule still selects the
    // same block — its exclusion-free form is exactly the old strict shape.
    const validCandidates = scanCandidates(lines)
        .map((candidate) => ({ candidate, sections: validStrictObject(candidate.content) }))
        .filter((entry): entry is { candidate: Candidate; sections: StrictObject } => entry.sections !== null);
    const exclusionsOf = (sections: StrictObject) => {
        const over = (entries: string[]) => entries.length > SECTION_ENTRY_LIMIT || entries.some((entry) => entry.trim().length < 1 || entry.length > ENTRY_CAP_UNITS);
        return over(sections.strengths) || over(sections.gaps) || over(sections.next_steps) || (sections.summary !== null && (sections.summary.trim().length < 1 || sections.summary.length > ENTRY_CAP_UNITS));
    };
    const chosen = validCandidates.find((entry) => !exclusionsOf(entry.sections)) ?? validCandidates[0];
    if (chosen) {
        const { candidate, sections } = chosen;
        // The §3.1 selection rule: keep the first five eligible strings per section, in order; every
        // other nonempty string is excluded whole into remaining_text — the summary's first, then
        // section by section in array order — so one long or extra item never hides the structured view.
        const summarySelection = sections.summary !== null ? selectStrictEntries([sections.summary]) : null;
        const selected: Record<"strengths" | "gaps" | "next_steps", StrictSelection> = {
            strengths: selectStrictEntries(sections.strengths),
            gaps: selectStrictEntries(sections.gaps),
            next_steps: selectStrictEntries(sections.next_steps),
        };
        const base = strictRemainingText(lines, candidate);
        const excludedLines = [
            ...(summarySelection?.excluded ?? []),
            ...selected.strengths.excluded,
            ...selected.gaps.excluded,
            ...selected.next_steps.excluded,
        ];
        const remaining = [base, ...excludedLines].filter((part) => part !== "").join("\n");
        return {
            status: "strict",
            summary: summarySelection && summarySelection.kept.length > 0 ? summarySelection.kept[0] : null,
            strengths: selected.strengths.kept,
            gaps: selected.gaps.kept,
            next_steps: selected.next_steps.kept,
            remaining_text: remaining,
        };
    }

    return { status: "fallback", ...fallbackParse(paste) };
}
