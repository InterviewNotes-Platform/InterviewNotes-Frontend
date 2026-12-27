import { problemSectionHeading } from "@/lib/catalog/problem";
import type { StudyChapter, StudyGroup } from "@/lib/catalog/studyChapters";
import type { CatalogSection } from "@/lib/catalog/types";
import { depthOfSection, minutesFor, wordCount, type DepthChoice } from "./depth";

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
   /** A hint sequence: hidden like everything at its band, but never named or counted in a dashed row (RD-1 §2-3). */
   hint: boolean;
}

export interface DepthPlanChapter {
   id: string;
   title: string;
   index: number;
   /** The shallowest band of the chapter's parts: the depth at which anything of the chapter first shows. A chapter
       with no hideable parts bands essentials, so it always shows. */
   band: DepthChoice;
}

/**
 * One dashed row (RD-1 §3, integrator 8126617936), server-rendered in place: a run of consecutive same-band hidden
 * parts inside a visible chapter, or a run of consecutive chapters whose every part hides at one band. Rows are
 * static because hiding never reorders; the stylesheet alone decides which rows a depth shows, so the first paint
 * already carries them and nothing moves at mount. Hints never form, join or count in a row.
 */
export interface DepthRow {
   id: string;
   band: "depth" | "reference";
   scope: "chapter" | "parts";
   /** The chapter or part titles the row names, joined with a middle dot at render. */
   titles: string[];
   count: number;
   words: number;
   /** scope "chapter": render the row before this chapter. */
   beforeChapterId?: string;
   /** scope "parts": inside this chapter, before this part. */
   chapterId?: string;
   beforePartId?: string;
   /** The first element the Show button reveals — focus moves there so it is never lost with the row. */
   revealId: string;
}

export interface DepthPlan {
   chapters: DepthPlanChapter[];
   parts: DepthPart[];
   rows: DepthRow[];
   /** Cumulative minutes at 200 words a minute: Essentials, Essentials + Depth, everything. */
   minutes: Record<DepthChoice, number>;
   /** The addition each deeper band carries, for the control's "+N" labels. */
   additions: Record<DepthChoice, number>;
   /** Whether the band adds any words at all: an addition under half a minute rounds to zero yet exists, and
       the control reads "+<1m" for it exactly where this is true — never "+0m". */
   adds: Record<DepthChoice, boolean>;
}

const hintTitle = (where: string, count: number) => `Hints for ${where} (${count})`;

function sectionPart(section: CatalogSection, chapterId: string): DepthPart {
   return {
      id: section.id,
      title: problemSectionHeading(section) ?? "Additional detail",
      depth: depthOfSection(section),
      words: section.body.format === "markdown@1" ? wordCount(section.body.text) : 0,
      chapterId,
      hint: false,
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
      hint: true,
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

const RANK: Record<DepthChoice, number> = { essentials: 1, depth: 2, reference: 3 };

/** The rows of one chapter and of the chapter sequence, by the rules RD-1 §3 and the integrator's correction pin down. */
export function buildRows(planChapters: readonly DepthPlanChapter[], parts: readonly DepthPart[]): DepthRow[] {
   const rows: DepthRow[] = [];
   // Inside each chapter: maximal runs of consecutive same-band hideable parts, hints transparent and never counted.
   for (const chapter of planChapters) {
      const own = parts.filter((part) => part.chapterId === chapter.id);
      let run: DepthPart[] = [];
      const flush = () => {
         if (run.length === 0) return;
         const band = run[0].depth as "depth" | "reference";
         rows.push({
            id: `row-parts-${run[0].id}`,
            band,
            scope: "parts",
            titles: run.map((part) => part.title),
            count: run.length,
            words: run.reduce((total, part) => total + part.words, 0),
            chapterId: chapter.id,
            beforePartId: run[0].id,
            revealId: run[0].id,
         });
         run = [];
      };
      for (const part of own) {
         if (part.hint) continue; // transparent: a hint neither joins nor breaks a run
         if (part.depth === "essentials") {
            flush();
            continue;
         }
         if (run.length > 0 && run[0].depth !== part.depth) flush();
         run.push(part);
      }
      flush();
   }
   // Across chapters: maximal runs of consecutive chapters that band to the same hidden depth as a whole.
   let run: DepthPlanChapter[] = [];
   const flushChapters = () => {
      if (run.length === 0) return;
      const band = run[0].band as "depth" | "reference";
      const ids = new Set(run.map((chapter) => chapter.id));
      rows.push({
         id: `row-chapters-${run[0].id}`,
         band,
         scope: "chapter",
         titles: run.map((chapter) => chapter.title),
         count: run.length,
         words: parts.filter((part) => ids.has(part.chapterId)).reduce((total, part) => total + part.words, 0),
         beforeChapterId: run[0].id,
         revealId: run[0].id,
      });
      run = [];
   };
   for (const chapter of planChapters) {
      if (chapter.band === "essentials") {
         flushChapters();
         continue;
      }
      if (run.length > 0 && run[0].band !== chapter.band) flushChapters();
      run.push(chapter);
   }
   flushChapters();
   return rows;
}

/** The plan of the composed chapters, in exactly the reader's render order. `lockedPositions` are the spine
    positions carrying X-3 locked-part entries: those chapters keep their disclosure visible and never collapse. */
export function buildDepthPlan(chapters: readonly StudyChapter[], lockedPositions?: ReadonlySet<string>): DepthPlan {
   const parts: DepthPart[] = [];
   const planChapters: DepthPlanChapter[] = [];
   const withheldIds = new Set<string>();
   chapters.forEach((chapter, index) => {
      planChapters.push({ id: chapter.id, title: chapter.title, index: index + 1, band: "essentials" });
      if (chapter.withheld || lockedPositions?.has(chapter.position)) withheldIds.add(chapter.id);
      for (const group of chapter.groups) parts.push(...groupParts(group, chapter));
   });
   for (const planChapter of planChapters) {
      const own = parts.filter((part) => part.chapterId === planChapter.id);
      // A chapter with withheld material keeps its locked-parts disclosure or note visible (RD-1 §3: locked parts
      // stay as they are), so it never collapses as a whole; its released parts still hide inside it.
      if (own.length > 0 && !withheldIds.has(planChapter.id)) planChapter.band = own.reduce<DepthChoice>((shallowest, part) => (RANK[part.depth] < RANK[shallowest] ? part.depth : shallowest), "reference");
   }
   const rows = buildRows(planChapters, parts);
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
   const adds = { essentials: totals.essentials > 0, depth: totals.depth > 0, reference: totals.reference > 0 };
   return { chapters: planChapters, parts, rows, minutes, additions, adds };
}
