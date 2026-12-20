/**
 * The structured scope groups of a converted scope section (FE-3R §3 item 2). A converted section opens with
 * `**In scope.** <items>` and `**Out of scope.** <items>`, each a single sentence of comma-separated noun phrases
 * whose last item is joined with "and". Anything else — a missing half, prose, bullets — is not group-shaped, so the
 * section falls back to ordinary markdown rendering rather than lose content. Paragraphs after the two leads (for
 * example the Related links) stay ordinary markdown either way.
 *
 * The fallback matters beyond tidiness: a chip under "Out of scope" renders struck through, so anything that is not
 * really a list item must never become one. A lead is rejected when it carries a second sentence or a semicolon,
 * when an item is a clause rather than a noun phrase ("except where …", "which … owns"), or when an item's brackets
 * do not balance — in each case the whole section falls back, because half-chipped prose misleads more than plain
 * markdown.
 */
export interface ScopeGroups {
   inScope: string[];
   outOfScope: string[];
   /** Markdown that followed the two lead paragraphs, rendered in the ordinary flow; empty when nothing follows. */
   rest: string;
}

const LEAD = /^\*\*(In scope|Out of scope)\.\*\*\s+(.+)$/;

// Clause openers mark a carve-out or trailing clause rather than a noun phrase; an item starting with one means
// the lead is prose wearing a list's clothes, so the section must fall back rather than strike the clause through.
const CLAUSE = /^(?:except|which|unless|including|but|however|although|though|where|while|since|because|that)\b/i;

function balanced(text: string): boolean {
   const pairs: Record<string, string> = { ")": "(", "]": "[", "}": "{" };
   const stack: string[] = [];
   for (const char of text) {
      if (char === "(" || char === "[" || char === "{") stack.push(char);
      else if (pairs[char]) {
         if (stack.pop() !== pairs[char]) return false;
      }
   }
   return stack.length === 0;
}

/** One sentence of comma-separated items, its last joined with "and", or null when the text is not wholly item-shaped. */
function items(sentence: string): string[] | null {
   const text = sentence.trim().replace(/\.$/, "");
   if (!text) return null;
   // A second sentence means trailing prose that a chip list cannot represent; a semicolon means the items are not a plain comma list.
   if (/[.!?;]/.test(text)) return null;
   const parts = text.split(",").map((part) => part.trim());
   if (parts.some((part) => !part)) return null;
   const last = parts[parts.length - 1].replace(/^and\s+/, "");
   if (!last) return null;
   parts[parts.length - 1] = last;
   if (parts.some((part) => CLAUSE.test(part) || !balanced(part))) return null;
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
