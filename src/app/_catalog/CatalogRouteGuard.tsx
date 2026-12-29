import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import { getCatalogItemMeta, getCatalogTrack } from "@/lib/catalog/client";
import type { CatalogItemType } from "@/lib/catalog/types";

/**
 * An unknown entry 404s in the layout, before the page runs. Both reads are ones the segment already makes
 * (metadata, the Track page), shared within the request.
 */
export async function ItemRouteGuard({ type, slug, children }: { type: CatalogItemType; slug: string; children: ReactNode }) {
   if ((await getCatalogItemMeta(type, slug)).status === "notFound") notFound();
   return children;
}

export async function TrackRouteGuard({ slug, children }: { slug: string; children: ReactNode }) {
   if ((await getCatalogTrack(slug)).status === "notFound") notFound();
   return children;
}

/** A Module key the Track does not have 404s here too (FE-3 §6.4); the Track read is the one the page makes. */
export async function ModuleRouteGuard({ slug, moduleKey, children }: { slug: string; moduleKey: string; children: ReactNode }) {
   const result = await getCatalogTrack(slug);
   if (result.status === "notFound" || (result.status === "ok" && !result.data.modules.some(({ key }) => key === moduleKey))) notFound();
   return children;
}
