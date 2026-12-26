import Link from "next/link";

/**
 * The Tracks | Knowledge switch (spec §5.6 rule 2, design check 2026-12-27): both pages start with it, so
 * each is one step away from the other and from the Learn entry. Two real links of at least 44 px, the
 * current one carrying `aria-current="page"` and the underline; one plain line under it. Not sticky.
 */
export function LearnSwitch({ current }: { current: "tracks" | "knowledge" }) {
   const item = (active: boolean) =>
      `inline-flex min-h-11 items-center px-1 text-sm font-semibold transition-colors ${
         active ? "text-foreground underline underline-offset-8 decoration-[var(--gold)] decoration-2" : "text-muted-foreground hover:text-foreground"
      }`;
   return (
      <nav aria-label="Learn" className="mb-8 flex items-center gap-6 border-b border-border/60 md:mb-10">
         <Link href="/tracks" prefetch={false} aria-current={current === "tracks" ? "page" : undefined} className={item(current === "tracks")}>
            Tracks
         </Link>
         <Link href="/knowledge" prefetch={false} aria-current={current === "knowledge" ? "page" : undefined} className={item(current === "knowledge")}>
            Knowledge
         </Link>
      </nav>
   );
}
