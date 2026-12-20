import type { CatalogItem, CatalogSection, CatalogSpineEntry } from "./types";

export type StudyPresentation = "sections" | "disclosures";

export interface StudyGroup {
   key: string;
   /** A subsection heading for the whole group; null when each section carries its own heading or the chapter heading is enough. */
   title: string | null;
   sections: CatalogSection[];
   presentation: StudyPresentation;
}

export interface StudyChapter {
   /** Stable fragment id on the reader page. */
   id: string;
   title: string;
   position: string;
   /** Some material in the spine position was withheld from this caller. */
   withheld: boolean;
   groups: StudyGroup[];
}

/** Material whose home is the Practice workspace or its post-attempt review, not the worked-design Study reader. */
const PRACTICE_ONLY = new Set(["hint", "follow_ups", "rubric_dimension", "common_mistakes"]);

const CANONICAL_POSITIONS = ["frame", "requirements", "design", "ml_reasoning", "evaluate_and_scale", "depth_and_trade_offs", "reference_solution", "self_review"] as const;

/* Legacy fallback only, when an older backend sends no spine at all. With a spine, the spine and section positions win. */
const TYPE_POSITION = new Map<string, string>([
   ["prompt", "frame"],
   ["scope_clarification", "frame"],
   ["clarification", "frame"],
   ["assumption", "frame"],
   ["functional_requirements", "requirements"],
   ["non_functional_requirements", "requirements"],
   ["constraints", "requirements"],
   ["high_level_design", "design"],
   ["core_entities", "design"],
   ["interfaces", "design"],
   ["ml_objective", "ml_reasoning"],
   ["data", "ml_reasoning"],
   ["features", "ml_reasoning"],
   ["labels", "ml_reasoning"],
   ["model", "ml_reasoning"],
   ["training", "ml_reasoning"],
   ["inference", "ml_reasoning"],
   ["evaluation", "evaluate_and_scale"],
   ["integration", "evaluate_and_scale"],
   ["production_scaling", "evaluate_and_scale"],
   ["deep_dive", "depth_and_trade_offs"],
   ["trade_offs", "depth_and_trade_offs"],
   ["reference_design", "reference_solution"],
   ["alternative", "reference_solution"],
   ["level_expectations", "self_review"],
]);

function group(key: string, title: string | null, sections: readonly CatalogSection[], presentation: StudyPresentation = "sections"): StudyGroup | null {
   return sections.length > 0 ? { key, title, sections: [...sections], presentation } : null;
}

function ofTypes(sections: readonly CatalogSection[], types: readonly string[]): CatalogSection[] {
   return sections.filter((section) => types.includes(section.type));
}

function withoutTypes(sections: readonly CatalogSection[], types: readonly string[]): CatalogSection[] {
   return sections.filter((section) => !types.includes(section.type) && !PRACTICE_ONLY.has(section.type));
}

function groups(...entries: Array<StudyGroup | null>): StudyGroup[] {
   return entries.filter((entry): entry is StudyGroup => entry !== null);
}

function chapter(id: string, title: string, position: string, withheld: boolean, entries: StudyGroup[]): StudyChapter | null {
   return entries.length > 0 || withheld ? { id, title, position, withheld, groups: entries } : null;
}

function frameChapter(entry: CatalogSpineEntry, sections: readonly CatalogSection[]): StudyChapter[] {
   const known = ["prompt", "scope_clarification", "clarification", "assumption"];
   const result = chapter(
      "study-problem",
      "Problem statement",
      entry.position,
      entry.withheld === true,
      groups(
         group("statement", null, ofTypes(sections, ["prompt", "scope_clarification"])),
         group("clarifications", "Clarifying questions", ofTypes(sections, ["clarification"]), "disclosures"),
         group("assumptions", "Assumptions", ofTypes(sections, ["assumption"])),
         group("additional", "Additional framing", withoutTypes(sections, known))
      )
   );
   return result ? [result] : [];
}

function requirementsChapter(entry: CatalogSpineEntry, sections: readonly CatalogSection[]): StudyChapter[] {
   const known = ["functional_requirements", "non_functional_requirements", "constraints"];
   const result = chapter(
      "study-requirements",
      "Requirements",
      entry.position,
      entry.withheld === true,
      groups(
         group("functional", "Functional requirements", ofTypes(sections, ["functional_requirements"])),
         group("non-functional", "Non-functional requirements", ofTypes(sections, ["non_functional_requirements"])),
         group("constraints", "Constraints", ofTypes(sections, ["constraints"])),
         group("additional", "Additional requirements", withoutTypes(sections, known))
      )
   );
   return result ? [result] : [];
}

function designChapters(entry: CatalogSpineEntry, sections: readonly CatalogSection[]): StudyChapter[] {
   const withheld = entry.withheld === true;
   if (sections.length === 0) {
      const result = chapter("study-design", "Design", entry.position, withheld, []);
      return result ? [result] : [];
   }
   const high = ofTypes(sections, ["high_level_design"]);
   const entities = ofTypes(sections, ["core_entities"]);
   const interfaces = ofTypes(sections, ["interfaces"]);
   const lowRest = withoutTypes(sections, ["high_level_design", "core_entities", "interfaces"]);
   const lowGroups = groups(
      group("entities", "Core entities", entities),
      group("interfaces", "Interfaces", interfaces),
      group("additional", "Additional low-level design", lowRest)
   );
   return [
      chapter("study-high-level-design", "High-level design", entry.position, withheld, groups(group("high-level", null, high))),
      chapter("study-low-level-design", "Low-level design", entry.position, false, lowGroups),
   ].filter((result): result is StudyChapter => result !== null);
}

function singleChapter(entry: CatalogSpineEntry, sections: readonly CatalogSection[], id: string, title: string): StudyChapter[] {
   const result = chapter(id, title, entry.position, entry.withheld === true, groups(group("body", null, sections.filter((section) => !PRACTICE_ONLY.has(section.type)))));
   return result ? [result] : [];
}

function depthChapters(entry: CatalogSpineEntry, sections: readonly CatalogSection[]): StudyChapter[] {
   const withheld = entry.withheld === true;
   if (sections.length === 0) {
      const result = chapter("study-depth", "Depth and trade-offs", entry.position, withheld, []);
      return result ? [result] : [];
   }
   const dives = ofTypes(sections, ["deep_dive"]);
   const tradeOffs = ofTypes(sections, ["trade_offs"]);
   const rest = withoutTypes(sections, ["deep_dive", "trade_offs"]);
   const tradeGroups = groups(group("trade-offs", null, tradeOffs), group("additional", "Additional depth material", rest));
   return [
      chapter("study-deep-dives", "Deep dives", entry.position, withheld, groups(group("dives", null, dives, "disclosures"))),
      chapter("study-trade-offs", "Trade-offs", entry.position, false, tradeGroups),
   ].filter((result): result is StudyChapter => result !== null);
}

function referenceChapters(entry: CatalogSpineEntry, sections: readonly CatalogSection[]): StudyChapter[] {
   const withheld = entry.withheld === true;
   const reference = ofTypes(sections, ["reference_design"]);
   const alternatives = ofTypes(sections, ["alternative"]);
   const rest = withoutTypes(sections, ["reference_design", "alternative"]);
   return [
      chapter("study-reference-design", "Reference design", entry.position, withheld, groups(group("reference", null, reference), group("additional", "Additional reference material", rest))),
      chapter("study-alternatives", "Alternative approaches", entry.position, false, groups(group("alternatives", null, alternatives))),
   ].filter((result): result is StudyChapter => result !== null);
}

function seniorityChapter(entry: CatalogSpineEntry, sections: readonly CatalogSection[]): StudyChapter[] {
   const levels = ofTypes(sections, ["level_expectations"]);
   const additional = withoutTypes(sections, ["level_expectations"]);
   const result = chapter(
      "study-seniority",
      "Seniority expectations",
      entry.position,
      entry.withheld === true,
      groups(group("levels", null, levels), group("additional", "Additional expectations", additional))
   );
   return result ? [result] : [];
}

function chaptersFor(entry: CatalogSpineEntry, sections: readonly CatalogSection[]): StudyChapter[] {
   switch (entry.position) {
      case "frame":
         return frameChapter(entry, sections);
      case "requirements":
         return requirementsChapter(entry, sections);
      case "design":
         return designChapters(entry, sections);
      case "ml_reasoning":
         return singleChapter(entry, sections, "study-ml-reasoning", "ML reasoning");
      case "evaluate_and_scale":
         return singleChapter(entry, sections, "study-evaluation-scale", "Evaluation and scale");
      case "depth_and_trade_offs":
         return depthChapters(entry, sections);
      case "reference_solution":
         return referenceChapters(entry, sections);
      case "self_review":
         return seniorityChapter(entry, sections);
      default:
         return [];
   }
}

/**
 * Composes the Level-0 worked-design Study reader. Position order is the backend spine's; inside a position only
 * type-determined groups are reordered, with authored order inside every group. Practice-only sections are not rendered
 * here: the separate Practice workspace owns hints, follow-ups and post-attempt review; reference and alternatives remain static
 * Study material. Unknown non-practice sections are kept rather than dropped. With no spine (an older backend), known types fall back to their
 * canonical positions; sections that cannot be placed appear as additional material.
 */
export function composeStudyChapters(item: Pick<CatalogItem, "sections" | "spine">): StudyChapter[] {
   const spine = item.spine ?? [];
   const entries = new Map<string, CatalogSpineEntry>();
   for (const entry of spine) {
      if ((CANONICAL_POSITIONS as readonly string[]).includes(entry.position) && !entries.has(entry.position)) entries.set(entry.position, entry);
   }

   const positions = entries.size > 0 ? [...entries.keys()] : [...CANONICAL_POSITIONS];
   const placed = new Map<string, CatalogSection[]>();
   const loose: CatalogSection[] = [];
   for (const section of item.sections) {
      if (PRACTICE_ONLY.has(section.type)) continue;
      const position = entries.size > 0 ? (section.spine_position && entries.has(section.spine_position) ? section.spine_position : null) : (TYPE_POSITION.get(section.type) ?? null);
      if (position) placed.set(position, [...(placed.get(position) ?? []), section]);
      else loose.push(section);
   }

   const chapters: StudyChapter[] = [];
   for (const position of positions) {
      const entry = entries.get(position) ?? { position, kind: "interview_stage" as const, withheld: null };
      chapters.push(...chaptersFor(entry, placed.get(position) ?? []));
   }
   const additional = chapter("study-additional-material", "Additional material", "additional", false, groups(group("additional", null, loose)));
   if (additional) chapters.push(additional);
   return chapters;
}
