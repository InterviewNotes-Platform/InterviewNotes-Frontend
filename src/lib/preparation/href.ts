import { catalogHref } from "@/lib/catalog/routes";
import type { PrepResourceRef } from "./types";

/**
 * The route a preparation resource reference opens, or null when the reference is not a catalog item.
 * Only catalog items have public routes in v1; attempts, mistakes, notes and the rest render their
 * honest label without a link until their own surfaces exist.
 */
export function preparationResourceHref(resource: PrepResourceRef): string | null {
   return resource.kind === "catalog_item" ? catalogHref(resource.id) : null;
}
