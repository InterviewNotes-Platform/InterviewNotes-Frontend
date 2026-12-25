import type { ArchitectureInteractionView } from "@/components/learning/sceneTypes";
import { FlowDockMount } from "./FlowDockMount";
import { flowModelFor } from "./flowModelCache";

/** The dock's server half: the layout model is computed (once per scene per render pass) and handed down. */
export async function FlowDockServer({ view }: { view: ArchitectureInteractionView }) {
   const model = await flowModelFor(view);
   if (!model) return null;
   return <FlowDockMount view={view} model={model} />;
}
