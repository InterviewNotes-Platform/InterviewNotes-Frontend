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

export const LINE_PITCH = 17;
export const TEXT_SIZE = 13.5;

/**
 * Text width is estimated, never measured (there is no font server-side): per-character widths
 * calibrated against system-ui at the 13.5 px box size — lowercase/digit 7.0, uppercase 8.8, space 3.7,
 * hyphen/slash 4.5, other punctuation 4.0 — verified within 2 % on the corpus's real lines. The exact
 * browser-side pin rides the e2e layer; this one fails only genuine overflows.
 */
export function estimateLineWidth(line: string): number {
   let width = 0;
   for (const char of line) {
      if (char === " ") width += 3.7;
      else if (char === "-" || char === "/") width += 4.5;
      else if (char >= "A" && char <= "Z") width += 8.8;
      else if (char >= "a" && char <= "z") width += 7.0;
      else if (char >= "0" && char <= "9") width += 7.0;
      else width += 4.0;
   }
   return width;
}

/**
 * A lit node's label renders at weight 600, whose glyphs advance wider than the weight-500 calibration —
 * about 5 % across the corpus. The label never re-wraps when the node lights, so the width a line must fit
 * is always the bold one: the plain render simply keeps the same slack.
 */
export function estimateBoldLineWidth(line: string): number {
   return estimateLineWidth(line) * 1.05;
}

/** The horizontal inset of the shape's outline at vertical distance `d` from the box centre. */
export function horizontalInset(kind: "component" | "data_store" | "actor" | "outside", boxHeight: number, d: number): number {
   if (kind === "actor" || kind === "outside") {
      // A stadium: semicircular ends of radius h/2. At the centre the inset is zero; it grows towards
      // the top and bottom edges exactly as the circle curves in.
      const r = boxHeight / 2;
      const clamped = Math.min(Math.abs(d), r);
      return r - Math.sqrt(r * r - clamped * clamped);
   }
   // Rounded boxes and cylinder bodies have straight sides for any practical corner radius.
   return 0;
}

/**
 * The full width each line of a box's label may occupy, in line order: the box width less the shape's
 * inset at that line's vertical position and the 4 px clearance on each side. The vertical placement is
 * the renderer's: centred in the box, except the data store, whose text sits in the body region between
 * the cap and the base curve.
 */
export function lineRooms(box: { kind: "component" | "data_store" | "actor" | "outside"; x: number; y: number; width: number; height: number }, lineCount: number): number[] {
   const regionTop = box.kind === "data_store" ? box.y + 24 : box.y + 4;
   const regionBottom = box.kind === "data_store" ? box.y + box.height - 14 : box.y + box.height - 4;
   const regionCentre = (regionTop + regionBottom) / 2;
   const blockHeight = (lineCount - 1) * LINE_PITCH + TEXT_SIZE;
   const firstCentre = regionCentre - blockHeight / 2 + TEXT_SIZE / 2;
   const rooms: number[] = [];
   for (let index = 0; index < lineCount; index += 1) {
      const centreY = firstCentre + index * LINE_PITCH;
      const d = centreY - (box.y + box.height / 2);
      const inset = horizontalInset(box.kind, box.height, d);
      rooms.push(2 * (box.width / 2 - inset - 4));
   }
   return rooms;
}
