import Link from "next/link";

/**
 * The Tracks | Knowledge switch (spec §5.6, design check 2026-12-27): both pages start with it, so
 * each is one step away from the other and from the Learn entry. Two real links of at least 44 px, the
 * current one carrying `aria-current="page"`, weight 650 and the 2 px underline; one plain line under it —
 * the border — and the page's one sentence under that. Not sticky.
 */
export function LearnSwitch({ current }: { current: "tracks" | "knowledge" }) {
   const item = (active: boolean) =>
      `inline-flex min-h-11 items-center px-1 text-sm transition-colors ${
         active
            ? "font-[650] text-foreground underline underline-offset-8 decoration-[var(--gold)] decoration-2"
            : "font-semibold text-muted-foreground hover:text-foreground"
      }`;
   return (
      <div className="mb-8 md:mb-10">
         <nav aria-label="Learn" className="flex items-center gap-6 border-b border-border/60">
            <Link href="/tracks" prefetch={false} aria-current={current === "tracks" ? "page" : undefined} className={item(current === "tracks")}>
               Tracks
            </Link>
            <Link href="/knowledge" prefetch={false} aria-current={current === "knowledge" ? "page" : undefined} className={item(current === "knowledge")}>
               Knowledge
            </Link>
         </nav>
         <p className="mt-2 text-xs text-muted-foreground">{current === "tracks" ? "Ordered paths of Lessons and Problems" : "Short reference entries you can read in any order"}</p>
      </div>
   );
}
