"use client";

import { useState } from "react";
import { Pause, Play, Quote } from "lucide-react";
import { PageContainer } from "@/components/layout/PageContainer";
import { practiceEnabled } from "@/lib/practice-flag";
import { Button } from "@/components/ui/button";
import { SectionIntro } from "./SectionIntro";
import type { LibraryCounts } from "@/lib/catalog/libraryCounts";
import { TESTIMONIALS_SECTION, testimonialCards, type TestimonialCard } from "./home-copy";

type Testimonial = TestimonialCard;

function Card({ t, copy }: { t: Testimonial; copy?: boolean }) {
   return (
      <li aria-hidden={copy || undefined} className={`mx-2.5 flex w-[350px] shrink-0 ${copy ? "motion-reduce:hidden" : ""}`}>
         <figure className="m-0 w-full rounded-2xl border border-border/60 bg-card p-5">
            <div className="mb-3 flex items-center justify-between gap-3">
               <Quote aria-hidden="true" className="size-5 text-gold/60" />
               <span className="rounded-full border border-gold/60 bg-gold/15 px-2.5 py-0.5 text-xs font-bold text-foreground">{TESTIMONIALS_SECTION.cardLabel}</span>
            </div>
            <blockquote className="m-0 mb-4 text-sm leading-relaxed text-foreground/90">&ldquo;{t.quote}&rdquo;</blockquote>
            <figcaption className="flex items-center gap-3 border-t border-border/50 pt-3">
               <span aria-hidden="true" className="flex size-9 items-center justify-center rounded-full bg-primary/10 text-xs font-bold text-(--primary-text)">
                  {t.initials}
               </span>
               <span>
                  <span className="block text-sm font-semibold">{t.name}</span>
                  <span className="block text-xs text-muted-foreground">
                     {t.role} · {t.company}
                  </span>
               </span>
            </figcaption>
         </figure>
      </li>
   );
}

/** The loop covers wide windows: each half repeats the row's cards until it holds at least this many, so at six
 * cards of 370 px the half (2,220 px) is wider than a 1,920 px window and no blank space opens over the cycle. */
const MIN_HALF_CARDS = 6;

/** The row's track is two identical halves for the translate-by-half loop. Exactly the first occurrence of each card
 * stays readable; every repeat is hidden from assistive technology and under reduced motion, where the row becomes a
 * hand-scrolled strip of one copy per card. */
function loopTrack(items: readonly Testimonial[]): { t: Testimonial; copy: boolean }[] {
   if (items.length === 0) return [];
   const repetitions = Math.max(1, Math.ceil(MIN_HALF_CARDS / items.length));
   const half: { t: Testimonial; copy: boolean }[] = [];
   for (let repetition = 0; repetition < repetitions; repetition += 1) {
      for (const t of items) half.push({ t, copy: repetition > 0 });
   }
   return [...half, ...half.map(({ t }) => ({ t, copy: true }))];
}

/** Two rows of factual product cards that drift in opposite directions; hover, focus or the button pauses them, and reduced
 * motion stops them. The inventory cards carry the published catalog's scanned counts; a scan that never answered leaves
 * the count cards out rather than a number the catalog did not say. */
export function Testimonials({ libraryCounts = null }: { libraryCounts?: LibraryCounts | null }) {
   const [paused, setPaused] = useState(false);
   const items = testimonialCards(libraryCounts).filter((t) => t.name !== "Practice" || practiceEnabled());
   const split = Math.ceil(items.length / 2);
   const rows = [
      { track: "testimonial-scroll-left", items: items.slice(0, split), label: "Library facts, first row" },
      { track: "testimonial-scroll-right", items: items.slice(split), label: "Library facts, second row" },
   ].filter(({ items }) => items.length > 0);

   return (
      <section data-nosnippet aria-labelledby="home-testimonials-heading" data-paused={paused} className="overflow-hidden border-t border-border/50 py-20 md:py-28">
         <PageContainer>
            <SectionIntro id="home-testimonials-heading" label={TESTIMONIALS_SECTION.label} title={TESTIMONIALS_SECTION.heading} lead={TESTIMONIALS_SECTION.lead} />
            <div className="-mt-6 mb-10 flex justify-center motion-reduce:hidden">
               <Button type="button" variant="outline" onClick={() => setPaused((p) => !p)} className="h-11 gap-2 rounded-full px-5">
                  {paused ? <Play aria-hidden="true" className="size-4" /> : <Pause aria-hidden="true" className="size-4" />}
                  {paused ? "Play library facts" : "Pause library facts"}
               </Button>
            </div>
         </PageContainer>
         {rows.map(({ track, items, label }, row) => (
            <div key={track} className={`relative overflow-hidden motion-reduce:overflow-x-auto ${row === 0 ? "mb-5" : ""}`}>
               <div aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-0 z-10 w-24 bg-gradient-to-r from-background to-transparent" />
               <div aria-hidden="true" className="pointer-events-none absolute inset-y-0 right-0 z-10 w-24 bg-gradient-to-l from-background to-transparent" />
               <ul role="list" aria-label={label} tabIndex={0} className={`${track} m-0 flex w-max list-none p-0`}>
                  {loopTrack(items).map(({ t, copy }, i) => (
                     <Card key={`${t.name}-${i}`} t={t} copy={copy} />
                  ))}
               </ul>
            </div>
         ))}
      </section>
   );
}
