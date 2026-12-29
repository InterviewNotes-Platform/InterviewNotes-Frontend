import type { FlowDiagramModel } from "@/lib/flow/model";
import { chevronPath, cylinderPath, endDirection, orthogonalPath, pillPath, rectPath, splinePath, returnDirection } from "@/lib/flow/shapes";

/**
 * The chrome-less flow geometry for the diagram dock and the per-section snapshots (design answers on
 * specs#479, 8076956664 item 3): the same computed layout scaled into the caller's frame — no step dots,
 * buttons, labels, pulse, legend or "What moves". The caller's own lit set lights parts exactly as in
 * §6b item 2, and lines are drawn strongly only between two lit parts, as in the core view. When the
 * frame is too small to read labels (scale below about 0.6) the caller shows the lit-parts list instead —
 * that decision belongs to the caller, which knows its frame; this component only draws.
 *
 * Pure server-renderable SVG: no state, no effects, no event handlers.
 */
export function FlowStatic({ model, lit, width }: { model: FlowDiagramModel; lit: readonly string[]; width: number }) {
   const litSet = new Set(lit);
   const scale = Math.min(1, width / (model.width + 24));
   return (
      <svg
         role="group"
         aria-label={`${model.nodeCount} parts, drawn as a flow from left to right.`}
         viewBox={`0 0 ${model.width} ${model.height}`}
         width={model.width * scale}
         height={model.height * scale}
         style={{ display: "block", margin: "0 auto", maxWidth: "100%", height: "auto" }}
      >
         {model.edges.map((edge) => {
            if (!edge.onMainPath) return null;
            const strong = litSet.has(edge.source) && litSet.has(edge.target);
            const stroke = strong ? "var(--track-mark, var(--muted-foreground))" : "var(--flow-line-inactive)";
            return (
               <g key={edge.edgeId} aria-hidden="true">
                  <path
                     d={edge.cornerRadius > 0 ? orthogonalPath(edge.points, edge.cornerRadius) : splinePath(edge.points)}
                     style={{ fill: "none", stroke, strokeWidth: strong ? 2.25 : 1.25, strokeDasharray: edge.control ? "5 4" : undefined, strokeLinecap: "round" }}
                  />
                  {strong ? <path d={chevronPath(edge.points[edge.points.length - 1], endDirection(edge.points))} style={{ fill: "none", stroke, strokeWidth: 2.25, strokeLinecap: "round" }} /> : null}
                  {strong && edge.twoWay ? (
                     // Same reversal as the interactive diagram: the return arrow points back into the source.
                     <path
                        d={chevronPath(edge.points[0], returnDirection(edge.points))}
                        style={{ fill: "none", stroke, strokeWidth: 2.25, strokeLinecap: "round" }}
                     />
                  ) : null}
               </g>
            );
         })}
         {model.boxes.map((box) => {
            const on = litSet.has(box.nodeId);
            const shapePath =
               box.kind === "data_store"
                  ? cylinderPath(box.x, box.y, box.width, box.height)
                  : box.kind === "actor" || box.kind === "outside"
                    ? pillPath(box.x, box.y, box.width, box.height)
                    : rectPath(box.x, box.y, box.width, box.height);
            return (
               <g key={box.nodeId}>
                  <path
                     d={shapePath}
                     style={{
                        fill: on ? "var(--track-tint, var(--surface))" : "var(--surface)",
                        stroke: on ? "var(--track-mark, var(--muted-foreground))" : "var(--flow-box-outline-off)",
                        strokeWidth: on ? 2 : 1.25,
                        strokeDasharray: box.kind === "actor" || box.kind === "outside" ? "5 4" : undefined,
                     }}
                  />
                  <text
                     x={box.x + box.width / 2}
                     y={box.y + box.height / 2 - ((box.labelLines.length - 1) * 17) / 2 + 13.5 / 2 - 2}
                     textAnchor="middle"
                     style={{ fontSize: 13.5, fontWeight: on ? 600 : 500, fill: on ? "var(--track-ink, var(--foreground))" : "var(--flow-box-text-off)", fontFamily: "inherit" }}
                  >
                     {box.labelLines.map((line, index) => (
                        <tspan key={index} x={box.x + box.width / 2} dy={index === 0 ? 0 : 17} {...(box.labelLineCaps[index] != null ? { textLength: box.labelLineCaps[index], lengthAdjust: "spacingAndGlyphs" as const } : {})}>
                           {line}
                        </tspan>
                     ))}
                  </text>
               </g>
            );
         })}
      </svg>
   );
}
