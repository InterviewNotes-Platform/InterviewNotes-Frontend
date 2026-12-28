import type { ArchitectureInteractionView, SceneEdge, SceneNode } from "@/components/learning/sceneTypes";

/*
 * The build-up view's step derivation (RD-1 §4, owner-changed 2026-12-27 to one more view of the same flow
 * diagram): the design assembles requirement by requirement. The layout is computed once and boxes never
 * move between views — only their state changes: parts from earlier steps have the normal look, parts added
 * in this step the 'on' look with the small 'new' pill, parts still to come keep their space with a dashed
 * outline and no text, aria-hidden.
 */

export interface BuildupStep {
   /** 0-based; the header reads 'Step k of n'. */
   index: number;
   /** The requirement this step builds, null for the closing 'Also in the design' step. */
   requirementId: string | null;
   /** Sentence case, from the Problem's requirement list; the requirement id when no short title exists. */
   title: string;
   /** The requirement sentence, empty for the closing step. */
   sentence: string;
   /** The author's trace note for this requirement. */
   traceNote: string;
   /** The parts this step adds. */
   newNodeIds: string[];
   /** Every part visible once this step is reached (earlier steps' plus this step's). */
   visibleNodeIds: string[];
   /** Requirements with no new parts of their own, merged into this step: 'also covers FR-6'. */
   alsoCovers: string[];
   /** New connections at this step: edges with both ends visible and at least one new end. */
   connections: { from: string; to: string; label?: string }[];
}

export interface BuildupModel {
   steps: BuildupStep[];
   /** NFR-style rows that never name a new part, listed once at the end: 'N more targets use parts already shown'. */
   coveredElsewhere: number;
   nodeCount: number;
}

/** A requirement's presentation text, as the Problem's requirement list authors it. */
export interface RequirementText {
   title: string | null;
   sentence: string;
}

const sentenceCase = (text: string) => (text.length === 0 ? text : text[0].toUpperCase() + text.slice(1));

function connectionsFor(edges: readonly SceneEdge[], visible: Set<string>, added: Set<string>, labels: Map<string, string>): BuildupStep["connections"] {
   return edges
      .filter((edge) => visible.has(edge.source) && visible.has(edge.target) && (added.has(edge.source) || added.has(edge.target)))
      .map((edge) => ({
         from: labels.get(edge.source) ?? edge.source,
         to: labels.get(edge.target) ?? edge.target,
         ...(edge.label ? { label: edge.label } : {}),
      }));
}

/**
 * The derivation, rules 1–6 exactly:
 * 1. requirement_map in order; a requirement's new parts are its component_ids not shown yet.
 * 2. Step 1 is the first requirement's new parts plus every kind=actor node, even when unmapped.
 * 3. A requirement with no new parts merges into the step before it ('also covers'); such NFRs are counted once at the end.
 * 4. Nodes no requirement names and that are not actors form the last step, 'Also in the design'.
 * 5. The step title is the requirement's short title in sentence case, else the id.
 * 6. New connections: both ends visible, at least one new.
 */
export function deriveBuildup(view: Pick<ArchitectureInteractionView, "scene" | "requirement_map">, requirements: ReadonlyMap<string, RequirementText>): BuildupModel | null {
   const scene = view.scene;
   const map = view.requirement_map;
   if (!scene || !map || map.length === 0) return null;

   const labels = new Map<string, string>(scene.nodes.map((node: SceneNode) => [node.node_id, node.label]));
   const actors = scene.nodes.filter((node) => node.kind === "actor").map((node) => node.node_id);
   const shown = new Set<string>();
   const steps: BuildupStep[] = [];
   let coveredElsewhere = 0;
   /** Rows absorbed into a step that exists only later or never: they merge forward into the step before them in
       walking order — the last step that exists once the walk reaches them. */
   let pendingMerge: string[] = [];

   const isNfr = (id: string) => /^(nfr|nar|nfar)/i.test(id);

   map.forEach((row, rowIndex) => {
      const fresh = row.component_ids.filter((id) => !shown.has(id) && labels.has(id));
      if (fresh.length === 0) {
         // Rule 3: nothing new — merge into the step BEFORE the row in the walk, the last step already standing
         // when the walk reaches it; merging forward would credit a later step with a requirement its own parts
         // never lit (Devin Review). NFRs without new parts are counted once at the end instead. Only a row
         // ahead of every step — the degenerate case where nothing has been built yet — waits in pendingMerge.
         if (isNfr(row.requirement_id)) coveredElsewhere += 1;
         else if (steps.length > 0) steps[steps.length - 1].alsoCovers.push(row.requirement_id);
         else pendingMerge.push(row.requirement_id);
         return;
      }
      // Rule 2: step 1 adds every actor, even unmapped.
      const withActors = rowIndex === 0 ? [...new Set([...actors.filter((id) => !shown.has(id)), ...fresh])] : fresh;
      withActors.forEach((id) => shown.add(id));
      const visible = new Set(shown);
      const added = new Set(withActors);
      const text = requirements.get(row.requirement_id);
      steps.push({
         index: steps.length,
         requirementId: row.requirement_id,
         title: text?.title ? sentenceCase(text.title) : row.requirement_id,
         sentence: text?.sentence ?? "",
         traceNote: row.trace_note,
         newNodeIds: withActors,
         visibleNodeIds: [...visible],
         alsoCovers: pendingMerge,
         connections: connectionsFor(scene.edges, visible, added, labels),
      });
      pendingMerge = [];
   });

   // Rule 3 tail: merged rows with no step after them attach to the last built step.
   if (pendingMerge.length > 0 && steps.length > 0) steps[steps.length - 1].alsoCovers.push(...pendingMerge);

   // Rule 4: nodes no requirement names and that are not actors — the closing step.
   const mapped = new Set(map.flatMap((row) => row.component_ids));
   const unnamed = scene.nodes.filter((node) => !mapped.has(node.node_id) && node.kind !== "actor" && !shown.has(node.node_id)).map((node) => node.node_id);
   if (unnamed.length > 0) {
      unnamed.forEach((id) => shown.add(id));
      const visible = new Set(shown);
      const added = new Set(unnamed);
      steps.push({
         index: steps.length,
         requirementId: null,
         title: "Also in the design",
         sentence: "",
         traceNote: "",
         newNodeIds: unnamed,
         visibleNodeIds: [...visible],
         alsoCovers: [],
         connections: connectionsFor(scene.edges, visible, added, labels),
      });
   }

   // A map that yields no steps at all — rows with empty component lists, no actors, nothing unmapped — is no
   // build-up lane: the switch must not render over an empty view (integrator review of b59c826).
   if (steps.length === 0) return null;

   return { steps, coveredElsewhere, nodeCount: scene.nodes.length };
}
