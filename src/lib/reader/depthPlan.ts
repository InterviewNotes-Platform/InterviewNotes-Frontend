import { problemSectionHeading } from "@/lib/catalog/problem";
import type { StudyChapter, StudyGroup } from "@/lib/catalog/studyChapters";
import type { CatalogSection } from "@/lib/catalog/types";
import { depthOfSection, minutesFor, visibleAt, wordCount, type DepthChoice } from "./depth";

/*
 * The depth plan of one Problem (RD-1 §1–3): every hideable part in render order, its band, its words and the
 * chapter it sits in, plus the minutes of each cumulative band. The control reads this plan; the DOM carries the
 * same depth on every part's wrapper, so the stylesheet hides and the controller never re-derives membership.
 */

export interface DepthPart {
   /** The anchor the part's DOM wrapper carries: the section id, or the first hint's id for a sequence. */
   id: string;
   title: string;
   depth: DepthChoice;
   words: number;
   chapterId: string;
}

export interface DepthPlanChapter {
   id: string;
   title: string;
   index: number;
}

export interface DepthPlan {
   chapters: DepthPlanChapter[];
   parts: DepthPart[];
   /** Cumulative minutes at 200 words a minute: Essentials, Essentials + Depth, everything. */
   minutes: Record<DepthChoice, number>;
   /** The addition each deeper band carries, for the control's "+N" labels. */
   additions: Record<DepthChoice, number>;
}

const hintTitle = (where: string, count: number) => `Hints for ${where} (${count})`;

function sectionPart(section: CatalogSection, chapterId: string): DepthPart {
   return {
      id: section.id,
      title: problemSectionHeading(section) ?? "Additional detail",
      depth: depthOfSection(section),
      words: section.body.format === "markdown@1" ? wordCount(section.body.text) : 0,
      chapterId,
   };
}

function hintPart(hints: readonly CatalogSection[], where: string, chapterId: string): DepthPart | null {
   if (hints.length === 0) return null;
   return {
      id: hints[0].id,
      title: hintTitle(where, hints.length),
      // The sequence hides at the deepest depth of its hints — the same rule the DOM annotation applies.
      depth: hints.reduce<DepthChoice>((deepest, hint) => {
         const here = depthOfSection(hint);
         const order: DepthChoice[] = ["essentials", "depth", "reference"];
         return order.indexOf(here) > order.indexOf(deepest) ? here : deepest;
      }, "essentials"),
      words: hints.reduce((total, hint) => total + (hint.body.format === "markdown@1" ? wordCount(hint.body.text) : 0), 0),
      chapterId,
   };
}

/** A group's parts in render order: hints sequences count as one closed block each, disclosures and open sections per section. */
function groupParts(group: StudyGroup, chapter: StudyChapter): DepthPart[] {
   if (group.presentation === "hints") {
      const part = hintPart(group.sections, chapter.title, chapter.id);
      return part ? [part] : [];
   }
   const parts: DepthPart[] = [];
   for (const section of group.sections) {
      // A unit's own hint sequence is its own closed block (RD-1 §2), rendered before the unit's body: its own
      // part, so the rows name it and find-in-page reaches it exactly like a chapter-level sequence.
      const unitHints = group.unitHints?.get(section.id);
      if (unitHints?.length) {
         const hints = hintPart(unitHints, problemSectionHeading(section) ?? "this section", chapter.id);
         if (hints) parts.push(hints);
      }
      const part = sectionPart(section, chapter.id);
      // A follow-up's branches render inside its disclosure; they hide with it and their words count in it.
      const branches = group.branches?.get(section.id) ?? [];
      part.words += branches.reduce((total, branch) => total + (branch.body.format === "markdown@1" ? wordCount(branch.body.text) : 0), 0);
      parts.push(part);
   }
   return parts;
}

/** The plan of the composed chapters, in exactly the reader's render order. */
export function buildDepthPlan(chapters: readonly StudyChapter[]): DepthPlan {
   const parts: DepthPart[] = [];
   const planChapters: DepthPlanChapter[] = [];
   chapters.forEach((chapter, index) => {
      planChapters.push({ id: chapter.id, title: chapter.title, index: index + 1 });
      for (const group of chapter.groups) parts.push(...groupParts(group, chapter));
   });
   const totals: Record<DepthChoice, number> = { essentials: 0, depth: 0, reference: 0 };
   for (const part of parts) totals[part.depth] += part.words;
   const minutes = {
      essentials: minutesFor(totals.essentials),
      depth: minutesFor(totals.essentials + totals.depth),
      reference: minutesFor(totals.essentials + totals.depth + totals.reference),
   };
   const additions = {
      essentials: minutes.essentials,
      depth: Math.max(0, minutes.depth - minutes.essentials),
      reference: Math.max(0, minutes.reference - minutes.depth),
   };
   return { chapters: planChapters, parts, minutes, additions };
}

/** What a chapter needs to show anything at all: the shallowest depth of its parts, null when every part shows everywhere. */
export function chapterNeeds(plan: DepthPlan, chapterId: string, choice: DepthChoice): DepthChoice | null {
   const parts = plan.parts.filter((part) => part.chapterId === chapterId);
   if (parts.length === 0 || parts.some((part) => visibleAt(part.depth, choice))) return null;
   return parts.reduce<DepthChoice>((shallowest, part) => (part.depth < shallowest ? part.depth : shallowest), "reference");
}
