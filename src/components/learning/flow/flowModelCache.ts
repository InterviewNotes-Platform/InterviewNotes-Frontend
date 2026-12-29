import { createHash } from "crypto";
import { cache } from "react";
import type { ArchitectureInteractionView } from "@/components/learning/sceneTypes";
import { buildFlowDiagramModel, type FlowDiagramModel } from "@/lib/flow/model";

/**
 * One layout per scene, computed once ever per server process — not once per request.
 *
 * React's `cache()` lasts a single render pass, so every page view paid the full elkjs layout again
 * (up to three quarters of a second on the largest real scenes). The layout is a deterministic function
 * of the served view, so finished models keep in a small bounded in-memory cache keyed by a hash of the
 * whole served view. The whole view is hashed — capabilities included — so a version served with less
 * access never reads a model built from one with more (integrator review, item 8). The per-render React
 * cache still wraps it: the same scene mounted in the body, the dock and the snapshots of one page is
 * one lookup, not three.
 *
 * Bound: 200 entries, insertion-order eviction. Models are a few tens of kilobytes; the cap is a handful
 * of megabytes in the worst case. Entries never expire — the served view is immutable content, and any
 * content change produces a different hash, so a stale model is never reachable.
 */

const MAX_ENTRIES = 200;
const store = new Map<string, Promise<FlowDiagramModel | null>>();

function stableStringify(value: unknown): string {
   if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "undefined";
   if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
   const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
   return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableStringify(v)}`).join(",")}}`;
}

function keyFor(view: ArchitectureInteractionView): string {
   return createHash("sha256").update(stableStringify(view)).digest("hex");
}

async function build(view: ArchitectureInteractionView): Promise<FlowDiagramModel | null> {
   try {
      return await buildFlowDiagramModel(view);
   } catch (error) {
      console.error("flow diagram: the layout computation failed; the text version renders instead:", error);
      return null;
   }
}

export const flowModelFor = cache(async (view: ArchitectureInteractionView): Promise<FlowDiagramModel | null> => {
   const key = keyFor(view);
   const hit = store.get(key);
   if (hit) {
      // Refresh the insertion position so hot entries survive eviction.
      store.delete(key);
      store.set(key, hit);
      return hit;
   }
   const built = build(view);
   store.set(key, built);
   while (store.size > MAX_ENTRIES) {
      const oldest = store.keys().next().value;
      if (oldest === undefined) break;
      store.delete(oldest);
   }
   return built;
});
