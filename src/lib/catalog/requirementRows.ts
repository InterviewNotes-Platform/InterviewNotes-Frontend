/**
 * The structured rows of a converted requirements section (FE-3R §3 item 3). A row is one authored line whose bold lead is
 * `<ID>: <title>.` followed by the row text, for example `1. **FR-1: score eligible ads online.** For each ad request, …`.
 * Anything else — a stray paragraph, a multi-line row, a table — is not row-shaped, so the section falls back to ordinary
 * markdown rendering rather than lose content. Level 0 renders only the ID and text; the served-by line, concept link,
 * highlight target and traceability matrix wait for the interaction-data contract.
 */
export interface RequirementRow {
   id: string;
   title: string;
   body: string;
}

const ROW = /^(?:\d+\.|-)\s+\*\*([A-Z][A-Z0-9]*(?:-[A-Z0-9]+)*):\s*([^*]+?)\.?\*\*\s*(.*)$/;

/** The rows of a requirements body, or null when the body is not wholly row-shaped. */
export function parseRequirementRows(text: string): RequirementRow[] | null {
   const lines = text.split("\n").filter((line) => line.trim().length > 0);
   if (lines.length === 0) return null;
   const rows: RequirementRow[] = [];
   for (const line of lines) {
      // Leading indentation is significant in Markdown (a nested item or a code block), so a row must start at the
      // line's first character; an indented row-shaped line makes the section prose-shaped and falls back.
      const match = ROW.exec(line);
      if (!match) return null;
      const [, id, title, body] = match;
      rows.push({ id, title: title.trim().replace(/\.$/, ""), body: body.trim() });
   }
   return rows.length > 0 ? rows : null;
}
