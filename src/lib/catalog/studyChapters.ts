import { followUpTree } from "./followUpTree";
import { sequenceHints } from "./hintSequences";
import type { CatalogItem, CatalogSection, CatalogSpineEntry } from "./types";

export type StudyPresentation = "sections" | "disclosures" | "hints";

export interface StudyGroup {
   key: string;
   /** A subsection heading for the whole group; null when each section carries its own heading or the chapter heading is enough. */
   title: string | null;
   sections: CatalogSection[];
   presentation: StudyPresentation;
   /** For a unit group, ordered hint sequences keyed by the released unit they target. */
   unitHints?: ReadonlyMap<string, CatalogSection[]>;
   /** For a follow-up group, branch follow-ups keyed by their released top-level parent. */
   branches?: ReadonlyMap<string, CatalogSection[]>;
   /** The first hint sequence in presentation order carries the one explanatory line. */
   explain?: boolean;
   /** The unit whose hint sequence is first in presentation order, when a unit sequence carries the explanation. */
   explainUnit?: string;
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

export const CANONICAL_POSITIONS = [
   "frame",
   "requirements",
   "design",
   "ml_reasoning",
   "evaluate_and_scale",
   "object_model",
   "interfaces_and_contracts",
   "behavior_and_state",
   "verification",
   "depth_and_trade_offs",
   "follow_ups",
   "reference_solution",
   "self_review",
] as const;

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
   ["follow_ups", "follow_ups"],
   ["reference_design", "reference_solution"],
   ["alternative", "reference_solution"],
   ["summary", "reference_solution"],
   ["level_expectations", "self_review"],
   ["rubric_dimension", "self_review"],
   ["common_mistakes", "self_review"],
   ["object_model", "object_model"],
   ["interface_contracts", "interfaces_and_contracts"],
   ["behavior_and_state", "behavior_and_state"],
   ["verification", "verification"],
]);

function group(key: string, title: string | null, sections: readonly CatalogSection[], presentation: StudyPresentation = "sections", extra: Partial<StudyGroup> = {}): StudyGroup | null {
   return sections.length > 0 ? { key, title, sections: [...sections], presentation, ...extra } : null;
}

function hintGroup(key: string, hints: readonly CatalogSection[], explain = false): StudyGroup | null {
   return group(key, null, hints, "hints", { explain });
}

function ofTypes(sections: readonly CatalogSection[], types: readonly string[]): CatalogSection[] {
   return sections.filter((section) => types.includes(section.type));
}

function withoutTypes(sections: readonly CatalogSection[], types: readonly string[]): CatalogSection[] {
   return sections.filter((section) => !types.includes(section.type));
}

function groups(...entries: Array<StudyGroup | null>): StudyGroup[] {
   return entries.filter((entry): entry is StudyGroup => entry !== null);
}

function chapter(id: string, title: string, position: string, withheld: boolean, entries: StudyGroup[]): StudyChapter | null {
   return entries.length > 0 || withheld ? { id, title, position, withheld, groups: entries } : null;
}

function frameChapter(entry: CatalogSpineEntry, sections: readonly CatalogSection[]): StudyChapter[] {
   const known = ["prompt", "scope_clarification", "clarification", "assumption", "hint"];
   const result = chapter(
      "study-problem",
      "Problem statement",
      entry.position,
      entry.withheld === true,
      groups(
         group("statement", null, ofTypes(sections, ["prompt", "scope_clarification"])),
         hintGroup("hints", ofTypes(sections, ["hint"])),
         group("clarifications", "Clarifying questions", ofTypes(sections, ["clarification"]), "disclosures"),
         group("assumptions", "Assumptions", ofTypes(sections, ["assumption"])),
         group("additional", "Additional framing", withoutTypes(sections, known))
      )
   );
   return result ? [result] : [];
}

function requirementsChapter(entry: CatalogSpineEntry, sections: readonly CatalogSection[]): StudyChapter[] {
   const known = ["functional_requirements", "non_functional_requirements", "constraints", "hint"];
   const result = chapter(
      "study-requirements",
      "Requirements",
      entry.position,
      entry.withheld === true,
      groups(
         hintGroup("hints", ofTypes(sections, ["hint"])),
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
   const hints = ofTypes(sections, ["hint"]);
   const lowRest = withoutTypes(sections, ["high_level_design", "core_entities", "interfaces", "hint"]);
   const highGroups = groups(hintGroup("hints", hints), group("entities", "Core entities", entities), group("high-level", null, high));
   const lowGroups = groups(group("interfaces", "Interfaces", interfaces), group("additional", "Additional low-level design", lowRest));
   return [
      chapter("study-high-level-design", "High-level design", entry.position, withheld, highGroups),
      chapter("study-low-level-design", "Low-level design", entry.position, false, lowGroups),
   ].filter((result): result is StudyChapter => result !== null);
}

function singleChapter(entry: CatalogSpineEntry, sections: readonly CatalogSection[], id: string, title: string): StudyChapter[] {
   const result = chapter(
      id,
      title,
      entry.position,
      entry.withheld === true,
      groups(hintGroup("hints", ofTypes(sections, ["hint"])), group("body", null, withoutTypes(sections, ["hint"])))
   );
   return result ? [result] : [];
}

function depthChapters(entry: CatalogSpineEntry, sections: readonly CatalogSection[]): StudyChapter[] {
   const withheld = entry.withheld === true;
   if (sections.length === 0) {
      const result = chapter("study-depth", "Depth and trade-offs", entry.position, withheld, []);
      return result ? [result] : [];
   }
   const hints = ofTypes(sections, ["hint"]);
   const dives = ofTypes(sections, ["deep_dive"]);
   const tradeOffs = ofTypes(sections, ["trade_offs"]);
   const rest = withoutTypes(sections, ["deep_dive", "trade_offs", "hint"]);
   const sequences = sequenceHints(entry.position, hints, [...dives, ...tradeOffs]);
   const stageHints = hintGroup("hints", sequences.stage);
   const deepGroup = group("dives", null, dives, "disclosures", { unitHints: sequences.units });
   const tradeGroups = groups(group("trade-offs", null, tradeOffs, "sections", { unitHints: sequences.units }), group("additional", "Additional depth material", rest));
   const deepEntries = dives.length > 0 ? groups(stageHints, deepGroup) : [];
   const tradeEntries = dives.length > 0 ? tradeGroups : groups(stageHints, ...tradeGroups);
   return [
      chapter("study-deep-dives", "Deep dives", entry.position, withheld, deepEntries),
      chapter("study-trade-offs", "Trade-offs", entry.position, false, tradeEntries),
   ].filter((result): result is StudyChapter => result !== null);
}

function followUpsChapter(entry: CatalogSpineEntry, sections: readonly CatalogSection[], released: readonly CatalogSection[]): StudyChapter[] {
   const hints = ofTypes(sections, ["hint"]);
   const followUps = ofTypes(sections, ["follow_ups"]);
   const rest = withoutTypes(sections, ["hint", "follow_ups"]);
   const sequences = sequenceHints(entry.position, hints, followUps);
   const tree = followUpTree(followUps, released);
   const result = chapter(
      "study-follow-ups",
      "Follow-ups",
      entry.position,
      entry.withheld === true,
      groups(
         hintGroup("hints", sequences.stage),
         group("follow-ups", null, tree.top, "disclosures", { unitHints: sequences.units, branches: tree.branches }),
         group("additional", "Additional follow-up material", rest)
      )
   );
   return result ? [result] : [];
}

function referenceChapters(entry: CatalogSpineEntry, sections: readonly CatalogSection[]): StudyChapter[] {
   const reference = ofTypes(sections, ["reference_design"]);
   const alternatives = ofTypes(sections, ["alternative"]);
   const rest = withoutTypes(sections, ["reference_design", "alternative"]);
   const entries = groups(
      group("reference", null, reference, "disclosures"),
      group("alternatives", alternatives.length > 0 && reference.length > 0 ? "Alternative approaches" : null, alternatives),
      group("additional", "Additional reference material", rest)
   );
   const result = chapter(
      reference.length > 0 ? "study-reference-solution" : alternatives.length > 0 ? "study-alternatives" : "study-reference-material",
      reference.length > 0 ? (alternatives.length > 0 ? "Reference solution and alternatives" : "Reference solution") : alternatives.length > 0 ? "Alternative approaches" : "Reference material",
      entry.position,
      entry.withheld === true,
      entries
   );
   return result ? [result] : [];
}

function seniorityChapter(entry: CatalogSpineEntry, sections: readonly CatalogSection[]): StudyChapter[] {
   const levels = ofTypes(sections, ["level_expectations"]);
   const rubric = ofTypes(sections, ["rubric_dimension"]);
   const mistakes = ofTypes(sections, ["common_mistakes"]);
   const additional = withoutTypes(sections, ["level_expectations", "rubric_dimension", "common_mistakes"]);
   const review = rubric.length > 0 || mistakes.length > 0;
   const result = chapter(
      "study-seniority",
      levels.length > 0 ? (review ? "Seniority and self-review" : "Seniority expectations") : "Self-review",
      entry.position,
      entry.withheld === true,
      groups(
         group("levels", null, levels),
         group("rubric", rubric.length > 0 ? "Rubric" : null, rubric, "disclosures"),
         group("mistakes", null, mistakes, "disclosures"),
         group("additional", "Additional expectations", additional)
      )
   );
   return result ? [result] : [];
}

function chaptersFor(entry: CatalogSpineEntry, sections: readonly CatalogSection[], released: readonly CatalogSection[]): StudyChapter[] {
   switch (entry.position) {
      case "frame":
         return frameChapter(entry, sections);
      case "requirements":
         return requirementsChapter(entry, sections);
      case "design":
         return designChapters(entry, sections);
      case "ml_reasoning":
         return singleChapter(entry, sections, "study-ml-reasoning", "ML reasoning");
      case "object_model":
         return singleChapter(entry, sections, "study-object-model", "Object model");
      case "interfaces_and_contracts":
         return singleChapter(entry, sections, "study-interfaces-contracts", "Interfaces and contracts");
      case "behavior_and_state":
         return singleChapter(entry, sections, "study-behavior-state", "Behavior and state");
      case "verification":
         return singleChapter(entry, sections, "study-verification", "Verification");
      case "evaluate_and_scale":
         return singleChapter(entry, sections, "study-evaluation-scale", "Evaluation and scale");
      case "depth_and_trade_offs":
         return depthChapters(entry, sections);
      case "follow_ups":
         return followUpsChapter(entry, sections, released);
      case "reference_solution":
         return referenceChapters(entry, sections);
      case "self_review":
         return seniorityChapter(entry, sections);
      default:
         return [];
   }
}

/** R-03: transcripts, source notes and the design quiz leave the main reading path and open on request — each is a
    closed block in its own spine place, never reordered across positions (RD-1 §2, owner decision 25 Dec). Clarifying
    questions and rubric dimensions already read closed in this reader; the walkthrough, the evidence references and
    the design quiz join them here. */
const REFERENCE_CLOSED_TYPES = new Set(["interaction_walkthrough", "evidence_references", "design_quiz"]);

/** Moves the R-03 types out of open groups into closed disclosure blocks, same chapter, spine order untouched. */
function closeReferenceBlocks(chapters: StudyChapter[]): void {
   for (const studyChapter of chapters) {
      for (const studyGroup of studyChapter.groups) {
         if (studyGroup.presentation !== "sections") continue;
         const closed = studyGroup.sections.filter((section) => REFERENCE_CLOSED_TYPES.has(section.type));
         if (closed.length === 0) continue;
         studyGroup.sections = studyGroup.sections.filter((section) => !REFERENCE_CLOSED_TYPES.has(section.type));
         studyChapter.groups.push({ key: `reference-closed-${studyGroup.key}`, title: null, sections: closed, presentation: "disclosures" });
      }
      // A group the extraction emptied out renders nothing and misleads no one, so it is dropped.
      studyChapter.groups = studyChapter.groups.filter((studyGroup) => studyGroup.sections.length > 0);
   }
}

/**
 * Composes the Level-0 worked-design Study reader. Position order is the backend spine's; inside a position only
 * type-determined groups are reordered, with authored order inside every group. Because the availability-aware Practice
 * reference boundary does not exist yet, this transitional reader preserves today's released hints, follow-ups, reference,
 * rubric and mistakes material behind closed controls instead of silently removing it. Alternatives remain open static Study
 * comparison material. Unknown sections are kept rather than dropped. With no spine (an older backend), known types fall back
 * to their canonical positions; sections that cannot be placed appear as additional material, while hints without a valid
 * interview-stage home are not rendered outside that home.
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
      // The reading-depth amendment's summary (§4) is positioned in reference_solution semantically but is never
      // chapter material: the closed summary place at the top of the Problem renders it (RD-1), and practice
      // never sees it. It composes neither here nor into the additional-material catch-all.
      if (section.type === "summary") continue;
      const position = entries.size > 0 ? (section.spine_position && entries.has(section.spine_position) ? section.spine_position : null) : (TYPE_POSITION.get(section.type) ?? null);
      if (section.type === "hint") {
         const stage = position ? entries.get(position) : undefined;
         if (entries.size === 0 || !stage || stage.kind !== "interview_stage") continue;
      }
      if (position) placed.set(position, [...(placed.get(position) ?? []), section]);
      else loose.push(section);
   }

   const chapters: StudyChapter[] = [];
   for (const position of positions) {
      const entry = entries.get(position) ?? { position, kind: "interview_stage" as const, withheld: null };
      chapters.push(...chaptersFor(entry, placed.get(position) ?? [], item.sections));
   }
   const additional = chapter("study-additional-material", "Additional material", "additional", false, groups(group("additional", null, loose)));
   if (additional) chapters.push(additional);

   closeReferenceBlocks(chapters);

   let explained = false;
   const unitsInOrder = (studyGroup: StudyGroup) => studyGroup.sections.flatMap((section) => [section, ...(studyGroup.branches?.get(section.id) ?? [])]);
   for (const studyChapter of chapters) {
      for (const studyGroup of studyChapter.groups) {
         if (!explained && studyGroup.presentation === "hints" && studyGroup.sections.length > 0) {
            studyGroup.explain = true;
            explained = true;
         }
         if (!explained && studyGroup.unitHints) {
            const unit = unitsInOrder(studyGroup).find(({ id }) => studyGroup.unitHints?.has(id));
            if (unit) {
               studyGroup.explainUnit = unit.id;
               explained = true;
            }
         }
      }
   }
   return chapters;
}

/** The Problem's one summary section (reading-depth amendment §4: optional, non-repeatable), rendered closed
    at the top of the Problem in the RD-1 look — never inside the chapters and never in practice. */
export function problemSummary(sections: readonly CatalogSection[]): CatalogSection | null {
   return sections.find((section) => section.type === "summary") ?? null;
}
