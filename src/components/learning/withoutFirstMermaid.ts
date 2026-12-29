/**
 * Removes the first complete ```mermaid fence from Markdown source, or returns the input unchanged when there is
 * none. Used only when a valid interaction payload enhances that exact position (contract v0 §4): the static
 * Mermaid is the fallback, the architecture card is the enhancement, and rendering both would duplicate the figure.
 * Fences inside longer fences are not a markdown@1 shape, so a line-anchored scan is exact.
 */
export function withoutFirstMermaid(text: string): string {
   const lines = text.split("\n");
   let start = -1;
   for (let index = 0; index < lines.length; index++) {
      if (/^```mermaid(?:\s|$)/.test(lines[index])) {
         start = index;
         break;
      }
   }
   if (start === -1) return text;
   for (let index = start + 1; index < lines.length; index++) {
      if (/^```\s*$/.test(lines[index])) {
         return [...lines.slice(0, start), ...lines.slice(index + 1)].join("\n");
      }
   }
   return text;
}
