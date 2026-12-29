/**
 * The label geometry of the flow diagram, shared by the layout (which needs each box's height before
 * ELK runs) and the model. server-only like everything in this lane.
 */

/**
 * The label rule (design answer (b), specs#479 8081359859): wrap at 20 characters on spaces, also
 * allowing a break right after "/" or "-"; a single word still over 20 breaks at 20. At most 4 lines —
 * the fourth ends with "…" when the label continues, the full label always in the accessible name and
 * the part view. Five or more lines are a content defect: the audit lists them for D4.
 */
export function wrapLabel(label: string): { lines: string[]; truncated: boolean } {
   const lines: string[] = [];
   let rest = label.trim();
   while (rest.length > 20) {
      const window = rest.slice(0, 21);
      // The last breakable point inside the window: a space, or just after "/" or "-".
      let breakAt = -1;
      for (let index = 0; index < window.length; index += 1) {
         const char = window[index];
         if (char === " ") breakAt = index;
         else if ((char === "/" || char === "-") && index < 20) breakAt = index + 1;
      }
      if (breakAt <= 0) {
         // A single word over 20 characters: break it at 20.
         lines.push(rest.slice(0, 20));
         rest = rest.slice(20).trim();
         continue;
      }
      lines.push(rest.slice(0, breakAt).trim());
      rest = rest.slice(breakAt).trim();
   }
   if (rest) lines.push(rest);
   if (lines.length <= 4) return { lines, truncated: false };
   const kept = lines.slice(0, 4);
   // The fourth line ends with the ellipsis; shorten it first when the mark would push it past 20.
   let last = kept[3];
   while ((last + "…").length > 20 && last.length > 0) last = last.slice(0, -1);
   kept[3] = `${last.trimEnd()}…`;
   return { lines: kept, truncated: true };
}

/** The box height by shape and line count (design answer (b)); ELK lays out these real heights. */
export function boxHeightFor(kind: "component" | "data_store" | "actor" | "outside", lineCount: number): number {
   if (kind === "data_store") return Math.max(70, 38 + 17 * lineCount);
   if (kind === "actor" || kind === "outside") {
      if (lineCount <= 2) return 70;
      if (lineCount === 3) return 80;
      return 96;
   }
   // Rounded box and stage: 70 for 1-3 lines, 86 for 4.
   return lineCount <= 3 ? 70 : 86;
}

/** The node kind, shared by the layout (which needs the height before ELK) and the model. */
export function flowNodeKind(node: { kind: string }): "component" | "data_store" | "actor" | "outside" {
   return node.kind === "data_store" ? "data_store" : node.kind === "actor" ? "actor" : node.kind === "external_service" ? "outside" : "component";
}
