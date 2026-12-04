"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { ItemNavigationCore } from "@/lib/catalog/navigation";
import type { CatalogItem, CatalogLazyItem, CatalogSection } from "@/lib/catalog/types";
import { createClient } from "@/lib/supabase/client";
import { ProblemPage } from "@/app/_catalog/ProblemPage";


const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;
const isString = (value: unknown): value is string => typeof value === "string";

/** Exactly the server client's `isBody`/`isLink`/`isSection` rules, duplicated for a browser bundle. */
function isBodyShape(value: unknown): boolean {
   return isRecord(value) && value.format === "markdown@1" && isString(value.text);
}

function isLinkShape(value: unknown): boolean {
   return (
      isRecord(value) &&
      typeof value.withheld === "boolean" &&
      (value.target === null || isString(value.target)) &&
      (value.target === null) === value.withheld
   );
}

function isSectionShape(value: unknown): value is CatalogSection {
   return (
      isRecord(value) &&
      isString(value.id) &&
      isString(value.type) &&
      (value.title === null || isString(value.title)) &&
      isBodyShape(value.body) &&
      (value.spine_position === undefined || value.spine_position === null || isString(value.spine_position)) &&
      (value.link === undefined || value.link === null || isLinkShape(value.link)) &&
      (value.dimension === undefined || value.dimension === null || isString(value.dimension))
   );
}

/**
 * EXPERIMENT TOOLING, not catalog presentation: this client component deliberately lives outside `components/catalog`
 * because the catalog boundary guards (correctly) keep every catalog source server-rendered — and this experiment's
 * entire purpose is to measure the alternative. It exists only behind the local `CATALOG_LAZY_CHUNKS` flag; with the
 * flag unset it is never imported by any rendered page. If the experiment is rejected, this file is deleted; if it is
 * ever adopted, the boundary guards must be renegotiated explicitly, not weakened by accretion.
 *
 * The browser half of the lazy-chunk experiment (contract v1): the server has already painted the small first payload
 * — the frame, challenge-first — and this loader reads the remaining section groups straight from the API, each read
 * re-authorized there and pinned to the manifest's content version. `progressive` reads one chunk at a time in spine
 * order; `prefetch` asks for all of them at once. Either way the composition is the page's own `ProblemPage`, so what
 * is measured against the baseline is the loading, not a different page.
 *
 * Contract semantics kept here: a 404 chunk is withheld-or-unknown and simply never renders; a 409 means the item was
 * republished between the manifest and the chunk, so loading stops fail-closed rather than mixing versions; a transport
 * failure is surfaced as a reload note instead of silent omission. Sections are placed in manifest order no matter
 * which answer arrives first. Without JavaScript the frame is still server-rendered; the rest never arrives — one of
 * the experiment's documented trade-offs, acceptable only because the flag is local.
 */
export function LazyProblemPage({
   manifest,
   navigation,
   stayOnDeployment,
   apiUrl,
   variant,
}: {
   manifest: CatalogLazyItem;
   navigation: ItemNavigationCore | null;
   stayOnDeployment: boolean;
   apiUrl: string;
   variant: "progressive" | "prefetch" | "onopen";
}) {
   // By chunk id, so a fast later chunk never overtakes a slower earlier one in the composition.
   const [arrived, setArrived] = useState<Record<string, CatalogSection[]>>({});
   const [outcome, setOutcome] = useState<"loading" | "complete" | "stale" | "failed">(manifest.chunks.length === 0 ? "complete" : "loading");
   const sentinelRef = useRef<HTMLDivElement>(null);

   useEffect(() => {
      // No one-shot guard: in development Strict Mode discards the first run, and a blocked replacement would leave
      // the page on its frame forever. A discarded run is cancelled here and simply never writes state.
      let cancelled = false;
      const pending = new Set(manifest.chunks.map(({ id }) => id));
      if (pending.size === 0) return;

      performance.mark("lazy-chunks-start");

      const readChunk = async (chunkId: string): Promise<"ok" | "missing" | "stale" | "failed"> => {
         let token: string | null = null;
         try {
            const { data } = await createClient().auth.getSession();
            token = data.session?.access_token ?? null;
         } catch {
            token = null;
         }
         const version = encodeURIComponent(manifest.content_version);
         let response: Response;
         try {
            response = await fetch(`${apiUrl}/catalog/items/problem/${encodeURIComponent(manifest.slug)}/chunks/${encodeURIComponent(chunkId)}?version=${version}`, {
               headers: { Accept: "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
               cache: "no-store",
               credentials: "omit",
            });
         } catch {
            return "failed";
         }
         if (response.status === 404) return "missing";
         if (response.status === 409) return "stale";
         if (!response.ok) return "failed";
         try {
            const chunk = (await response.json()) as { id?: unknown; sections?: unknown };
            // The answer is only used when it names the chunk asked for and every section carries a readable body —
            // the same shape rules the server client applies (isLazyChunk), repeated here because the browser read
            // cannot import the server-only module.
            if (chunk.id !== chunkId || !Array.isArray(chunk.sections)) return "failed";
            if (!(chunk.sections as unknown[]).every(isSectionShape)) return "failed";
            if (!cancelled) {
               setArrived((previous) => ({ ...previous, [chunkId]: chunk.sections as CatalogSection[] }));
               performance.mark(`lazy-chunk-${chunkId}`);
               // The stage and reveal owners follow a fragment once per navigation event; content that arrives after
               // mount is a new chance for the destination to exist, so they are asked to follow it again.
               window.dispatchEvent(new Event("catalog:lazy-content"));
            }
            return "ok";
         } catch {
            return "failed";
         }
      };

      const finish = (state: "complete" | "stale" | "failed") => {
         if (cancelled) return;
         setOutcome(state);
         performance.mark(`lazy-chunks-${state}`);
      };

      if (variant === "onopen") {
         // True on-demand retrieval: nothing is read until the reader's own progress asks for it. A sentinel at the
         // end of the rendered content is watched; while it is visible the next spine-order chunk is read, one at a
         // time, so a reader who never scrolls never pays for — and the server never serves — a single chunk. A
         // reader who reads to the bottom gets the same content as the eager variants, just later and only as fast
         // as they scroll. Two exceptions load everything at once, because demand cannot be located: a deep link
         // (the destination may live in any chunk) and printing is explicitly NOT handled — print stays a documented
         // regression of this experiment.
         const queue = manifest.chunks.map(({ id }) => id);
         // Every chunk read is memoized by id, so completion and escalation await the reads already in flight
         // rather than starting duplicates or — worse — finishing without them.
         const reads = new Map<string, Promise<"ok" | "missing" | "stale" | "failed">>();
         let stopped = false;
         let observer: IntersectionObserver | null = null;

         const readOnce = (id: string): Promise<"ok" | "missing" | "stale" | "failed"> => {
            let pending = reads.get(id);
            if (!pending) {
               pending = readChunk(id);
               reads.set(id, pending);
            }
            return pending;
         };

         const finishOnopen = (state: "complete" | "stale" | "failed") => {
            if (stopped) return;
            stopped = true;
            observer?.disconnect();
            finish(state);
         };

         const evaluate = (results: ("ok" | "missing" | "stale" | "failed")[]): "complete" | "stale" | "failed" =>
            results.includes("stale") ? "stale" : results.some((result) => result === "failed") ? "failed" : "complete";

         const loadAll = async (): Promise<void> => {
            observer?.disconnect();
            // Every chunk, including any already in flight: a slow first read that later answers stale or failed
            // must still decide the terminal state — finishing "complete" without it would mix versions silently.
            const results = await Promise.all(queue.map((id) => readOnce(id)));
            finishOnopen(evaluate(results));
         };

         const loadNext = async (): Promise<void> => {
            if (stopped || cancelled) return;
            const id = queue.find((candidate) => !reads.has(candidate));
            if (!id) {
               // Everything is at least in flight; completion is the settled outcome of all of them.
               const results = await Promise.all(queue.map((candidate) => readOnce(candidate)));
               return finishOnopen(evaluate(results));
            }
            const result = await readOnce(id);
            if (stopped) return;
            if (result === "stale" || result === "failed") return finishOnopen(result);
         };

         // Explicit navigation is demand too: when a fragment names a destination the rendered content does not
         // have, it must live in an unread chunk — but which one cannot be known, so everything is read at once.
         // The router's hash links use pushState (no hashchange); the Navigation API reports them where it exists.
         const loadForMissingDestination = () => {
            if (stopped) return;
            const hash = decodeURIComponent(window.location.hash.replace(/^#/, ""));
            if (hash && !document.getElementById(hash)) void loadAll();
         };
         const navigation = "navigation" in window ? (window as unknown as { navigation: EventTarget }).navigation : null;
         if (navigation) navigation.addEventListener("currententrychange", loadForMissingDestination);
         window.addEventListener("hashchange", loadForMissingDestination);

         if (window.location.hash) {
            void loadAll();
            return () => {
               cancelled = true;
               if (navigation) navigation.removeEventListener("currententrychange", loadForMissingDestination);
               window.removeEventListener("hashchange", loadForMissingDestination);
            };
         }
         const sentinel = sentinelRef.current;
         if (!sentinel || typeof IntersectionObserver === "undefined") {
            return () => {
               cancelled = true;
               if (navigation) navigation.removeEventListener("currententrychange", loadForMissingDestination);
               window.removeEventListener("hashchange", loadForMissingDestination);
            };
         }
         let busy = false;
         observer = new IntersectionObserver((entries) => {
            if (!entries.some((entry) => entry.isIntersecting) || busy || stopped) return;
            busy = true;
            void loadNext().finally(() => {
               busy = false;
               // Content grew while the sentinel was already visible: the observer will not fire again for a
               // continuous intersection, so re-check whether the reader is still at the end. Once every chunk
               // is settled the observer is disconnected in finishOnopen and this re-arm never happens.
               if (!cancelled && !stopped && sentinel.getBoundingClientRect().top < window.innerHeight) {
                  observer?.unobserve(sentinel);
                  observer?.observe(sentinel);
               }
            });
         });
         observer.observe(sentinel);
         return () => {
            cancelled = true;
            observer?.disconnect();
            if (navigation) navigation.removeEventListener("currententrychange", loadForMissingDestination);
            window.removeEventListener("hashchange", loadForMissingDestination);
         };
      }

      (async () => {
         if (variant === "prefetch") {
            const results = await Promise.all(manifest.chunks.map(({ id }) => readChunk(id)));
            finish(results.includes("stale") ? "stale" : results.some((result) => result === "failed") ? "failed" : "complete");
            return;
         }
         for (const { id } of manifest.chunks) {
            const result = await readChunk(id);
            if (result === "stale") return finish("stale");
            if (result === "failed") return finish("failed");
         }
         finish("complete");
      })();

      return () => {
         cancelled = true;
      };
      // The manifest is pinned by its content version; a new slug is a new page and remounts.
      // eslint-disable-next-line react-hooks/exhaustive-deps
   }, []);

   const item = useMemo<CatalogItem>(() => {
      const sections = [...manifest.initial_sections];
      for (const { id } of manifest.chunks) {
         if (arrived[id]) sections.push(...arrived[id]);
      }
      return {
         id: manifest.id,
         type: manifest.type,
         slug: manifest.slug,
         title: manifest.title,
         summary: manifest.summary,
         tags: manifest.tags,
         category: manifest.category,
         difficulty: manifest.difficulty,
         level: manifest.level,
         access: manifest.access,
         // The contract carries no top-level prose body or headings; a Problem's content is its sections.
         body: null,
         headings: [],
         sections,
         sections_withheld: manifest.sections_withheld,
         spine: manifest.spine,
      };
   }, [manifest, arrived]);

   return (
      <div data-lazy-variant={variant} data-lazy-outcome={outcome}>
         {outcome === "stale" ? (
            <p role="status" className="mx-auto max-w-prose px-6 pt-6 text-sm text-muted-foreground">
               This problem changed while it was loading. Reload to read the current version.
            </p>
         ) : outcome === "failed" ? (
            <p role="status" className="mx-auto max-w-prose px-6 pt-6 text-sm text-muted-foreground">
               Some sections could not be loaded. Reload to try again.
            </p>
         ) : null}
         <ProblemPage item={item} navigation={navigation} stayOnDeployment={stayOnDeployment} />
         <div ref={sentinelRef} aria-hidden="true" data-lazy-sentinel="" />
      </div>
   );
}
