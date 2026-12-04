import "server-only";

/**
 * The small-first-payload lazy-chunk experiment is local-only tooling (owner-approved as a development candidate,
 * never production wiring): `CATALOG_LAZY_CHUNKS` picks the browser loading variant — `progressive` reads one chunk
 * after another in spine order, `prefetch` asks for them all at once. Unset, the baseline is untouched.
 */
export type LazyVariant = "progressive" | "prefetch";

export function lazyChunksVariant(): LazyVariant | null {
   const flag = process.env.CATALOG_LAZY_CHUNKS;
   if (!process.env.API_URL || !process.env.NEXT_PUBLIC_API_URL) return null;
   if (flag === "progressive" || flag === "prefetch") return flag;
   return null;
}
