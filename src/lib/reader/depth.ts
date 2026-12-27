import type { CatalogSection } from "@/lib/catalog/types";

/*
 * The reading-depth control (RD-1 sections 1–3): every Problem section reads at one of three cumulative depths —
 * Essentials, + Depth or + Reference. The section's own server depth always wins; where it is absent the type
 * speaks, and everything the type map does not name is Depth. Depth only ever hides: the order never changes.
 */

export type DepthChoice = "essentials" | "depth" | "reference";
export const DEPTH_CHOICES: readonly DepthChoice[] = ["essentials", "depth", "reference"];

const RANK: Record<DepthChoice, number> = { essentials: 1, depth: 2, reference: 3 };

/** Essentials by type (RD-1 §2), exactly the owner's list. */
const ESSENTIALS_TYPES = new Set([
   "prompt",
   "scope_clarification",
   "functional_requirements",
   "non_functional_requirements",
   "high_level_design",
   "trade_offs",
   "common_mistakes",
   "ml_objective",
   "labels",
]);

/** Reference by type (RD-1 §2), exactly the owner's list. */
const REFERENCE_TYPES = new Set(["clarification", "interaction_walkthrough", "evidence_references", "rubric_dimension", "design_quiz", "hint"]);

/** The depth one section reads at: its own server value when known, else the type default — Depth for everything else. */
export function depthOfSection(section: Pick<CatalogSection, "type" | "depth">): DepthChoice {
   const own = section.depth;
   if (own === "essentials" || own === "depth" || own === "reference") return own;
   if (ESSENTIALS_TYPES.has(section.type)) return "essentials";
   if (REFERENCE_TYPES.has(section.type)) return "reference";
   return "depth";
}

/** Depth is cumulative: a choice shows its own band and every shallower one. */
export function visibleAt(sectionDepth: DepthChoice, choice: DepthChoice): boolean {
   return RANK[sectionDepth] <= RANK[choice];
}

/** The shallowest choice at which a section shows — the depth a hidden section needs. */
export const neededChoice = (sectionDepth: DepthChoice): DepthChoice => sectionDepth;

/**
 * The words a body carries outside code and diagrams: fenced blocks (``` — mermaid included) and inline code
 * never count, per RD-1 §1's minutes rule.
 */
export function wordCount(markdown: string): number {
   const withoutFences = markdown.replace(/```[^\n]*\n[\s\S]*?(?:```|$)/g, " ");
   const withoutInline = withoutFences.replace(/`[^`\n]*`/g, " ");
   const words = withoutInline.match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu);
   return words ? words.length : 0;
}

/** Minutes at 200 words a minute, rounded (RD-1 §1); a body always takes at least a minute. */
export function minutesFor(words: number): number {
   return words === 0 ? 0 : Math.max(1, Math.round(words / 200));
}

export const DEPTH_STORAGE_KEY = "in-depth";

/** A stored value speaks only when it is exactly one of the three choices. */
export function parseDepthChoice(value: string | null | undefined): DepthChoice | null {
   return value === "essentials" || value === "depth" || value === "reference" ? value : null;
}

/** The pre-paint read (RD-1 §1): the stored choice lands on `<html>` before the first paint, exactly like theme
    and sidebar, so the stylesheet hides without a flash — Essentials when nothing valid is stored or storage
    throws, because a first visit must never paint whole and then shrink. Without JavaScript nothing is set and
    every section renders — print and search engines included. */
export const DEPTH_PREPAIN_SCRIPT = `(function(){var v=null;try{v=localStorage.getItem("${DEPTH_STORAGE_KEY}");}catch(e){}document.documentElement.dataset.depth=v==="depth"||v==="reference"?v:"essentials";})();`;

/** The accessible names of the three radios (RD-1 §1), minutes included. */
export function depthNames(minutes: { essentials: number; depth: number; reference: number }): Record<DepthChoice, string> {
   return {
      essentials: `Essentials only, about ${minutes.essentials} minutes`,
      depth: `Essentials and Depth, about ${minutes.depth} minutes`,
      reference: `Everything, including Reference, about ${minutes.reference} minutes`,
   };
}

/** The control's visible labels. */
export const DEPTH_LABELS: Record<DepthChoice, string> = { essentials: "Essentials", depth: "+ Depth", reference: "+ Reference" };

/** What the phone button reads: the shallowest chosen band's short label. */
export const depthButtonLabel = (choice: DepthChoice): string => DEPTH_LABELS[choice];
