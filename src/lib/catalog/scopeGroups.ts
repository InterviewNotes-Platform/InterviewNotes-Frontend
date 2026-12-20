/**
 * The structured scope groups of a converted scope section (FE-3R §3 item 2). A converted section opens with
 * `**In scope.** <items>` and `**Out of scope.** <items>`, each a single sentence of comma-separated noun phrases
 * whose last item is joined with "and". Anything else — a missing half, prose, bullets — is not group-shaped, so the
 * section falls back to ordinary markdown rendering rather than lose content. Paragraphs after the two leads (for
 * example the Related links) stay ordinary markdown either way.
 */
export interface ScopeGroups {
   inScope: string[];
   outOfScope: string[];
   /** Markdown that followed the two lead paragraphs, rendered in the ordinary flow; empty when nothing follows. */
   rest: string;
}

const LEAD = /^\*\*(In scope|Out of scope)\.\*\*\s+(.+)$/;

/** One sentence of comma-separated items, its last joined with "and", or null when the text is not wholly item-shaped. */
function items(sentence: string): string[] | null {
   const text = sentence.trim().replace(/\.$/, "");
   if (!text) return null;
   const parts = text.split(",").map((part) => part.trim());
   if (parts.some((part) => !part)) return null;
   const last = parts[parts.length - 1].replace(/^and\s+/, "");
   if (!last) return null;
   parts[parts.length - 1] = last;
   return parts;
}

/** The scope groups of a scope body, or null when the body does not open with both bold leads in order. */
export function parseScopeGroups(text: string): ScopeGroups | null {
   const paragraphs = text.split(/\n\s*\n/).filter((paragraph) => paragraph.trim().length > 0);
   if (paragraphs.length < 2) return null;
   const first = LEAD.exec(paragraphs[0].trim());
   const second = LEAD.exec(paragraphs[1].trim());
   if (!first || !second || first[1] !== "In scope" || second[1] !== "Out of scope") return null;
   // Each lead is one single-line sentence group; a multi-line lead means prose structure the chips cannot represent.
   if (first[2].includes("\n") || second[2].includes("\n")) return null;
   const inScope = items(first[2]);
   const outOfScope = items(second[2]);
   if (!inScope || !outOfScope) return null;
   return { inScope, outOfScope, rest: paragraphs.slice(2).join("\n\n").trim() };
}
