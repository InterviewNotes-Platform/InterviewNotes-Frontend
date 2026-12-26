import Link from "next/link";
import type { ArchitectureInteractionView, SectionFocusEntry } from "@/components/learning/sceneTypes";
import { sceneTextDescription } from "@/components/learning/sceneTypes";
import { FlowStatic } from "./FlowStatic";
import { flowModelFor } from "./flowModelCache";

/**
 * The per-section snapshot on flow geometry (design answers 8076956664 item 3): the same computed layout,
 * scaled to the reading column, no reader chrome — the section's `section_focus` parts lit as in §6b item 2,
 * lines strong only between two lit parts. When the frame is too small to read labels (scale below about
 * 0.6) the lit-parts list shows instead of a shrunken diagram. Without a computable layout the snapshot is
 * the caption and the text description alone — never a broken figure.
 */

// The reading column is 46 rem; the snapshot's own padding leaves about 700 px for the figure.
const FRAME_WIDTH = 700;
const READABLE_SCALE = 0.6;

export async function FlowSnapshotServer({ view, focus, walkthroughHref }: { view: ArchitectureInteractionView; focus: SectionFocusEntry; walkthroughHref: string }) {
   const scene = view.scene;
   if (!scene) return null;
   const label = (nodeId: string): string => scene.nodes.find((node) => node.node_id === nodeId)?.label ?? nodeId;
   const names = focus.component_ids.map(label);
   const model = await flowModelFor(view);
   const scale = model ? Math.min(1, FRAME_WIDTH / (model.width + 24)) : 0;
   const drawable = model && scale >= READABLE_SCALE;
   return (
      <figure className="my-4 rounded-lg border border-border bg-card/60 p-3" aria-label={`${focus.caption} Highlighted: ${names.join(", ")}.`}>
         <div aria-hidden="true">
            {drawable ? (
               <FlowStatic model={model} lit={focus.component_ids} width={FRAME_WIDTH} />
            ) : (
               <ol className="list-decimal space-y-1 pl-5">
                  {focus.component_ids.map((nodeId) => (
                     <li key={nodeId} className="text-body-sm font-medium" style={{ color: "var(--track-ink, var(--foreground))" }}>
                        {label(nodeId)}
                     </li>
                  ))}
               </ol>
            )}
         </div>
         <figcaption className="mt-2 text-supporting text-muted-foreground">
            {focus.caption} <span className="text-foreground">Highlighted: {names.join(", ")}.</span>{" "}
            <Link href={walkthroughHref} className="inline-flex min-h-11 items-center font-medium text-foreground underline underline-offset-4 transition-micro hover:text-foreground/80">
               Open the walkthrough
            </Link>
         </figcaption>
         <span className="sr-only">{sceneTextDescription(scene)}</span>
      </figure>
   );
}
