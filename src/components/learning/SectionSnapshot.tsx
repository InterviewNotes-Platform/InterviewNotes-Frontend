import Link from "next/link";
import { ArchitectureCanvas } from "./ArchitectureCanvas";
import { sceneTextDescription, type Scene, type SectionFocusEntry } from "./sceneTypes";

/**
 * The non-interactive section snapshot (approved FE-3R §3 item 5): each of Problem statement, Requirements,
 * Low-level design and Trade-offs opens with a small static copy of the design's diagram with that section's
 * components highlighted, a one-line caption naming them, and "Open the walkthrough". Snapshots are not in the
 * tab order; the highlighted components are named in text so nothing depends on the visual. Drawn by the same
 * renderer from `section_focus` data — when no such data exists the section renders without a snapshot at all.
 * A server component: only the canvas island inside it hydrates.
 */
export function SectionSnapshot({ scene, focus, walkthroughHref }: { scene: Scene; focus: SectionFocusEntry; walkthroughHref: string }) {
   const label = (nodeId: string): string => scene.nodes.find((node) => node.node_id === nodeId)?.label ?? nodeId;
   const names = focus.component_ids.map(label);
   return (
      <figure className="my-4 rounded-lg border border-border bg-card/60 p-3" aria-label={`${focus.caption} Highlighted: ${names.join(", ")}.`}>
         <div aria-hidden="true">
            <ArchitectureCanvas scene={scene} highlight={{ nodeIds: focus.component_ids }} ariaLabel="" />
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
