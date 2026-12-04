import "server-only";

/**
 * The small-first-payload lazy-chunk experiment is local-only tooling (owner-approved as a development candidate,
 * never production wiring): `CATALOG_LAZY_CHUNKS` picks the browser loading variant — `progressive` reads one chunk
 * after another in spine order, `prefetch` asks for them all at once. Unset, the baseline is untouched. The page
 * never reads the environment itself (the route security boundary); it asks here.
 */
export function lazyChunksConfig(): { variant: "progressive" | "prefetch"; apiUrl: string } | null {
   const flag = process.env.CATALOG_LAZY_CHUNKS;
   const apiUrl = process.env.NEXT_PUBLIC_API_URL;
   if (!process.env.API_URL || !apiUrl) return null;
   if (flag === "progressive" || flag === "prefetch") return { variant: flag, apiUrl: apiUrl.replace(/\/$/, "") };
   return null;
}
