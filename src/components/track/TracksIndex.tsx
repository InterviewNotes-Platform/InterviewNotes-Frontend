import { ArrowRight } from "lucide-react";
import { PendingLink } from "@/components/navigation/PendingLink";
import { trackIdentityOfHref } from "@/lib/catalog/trackFamily";
import type { IndexOutline, IndexTrack, TracksIndex as TracksIndexData } from "@/lib/catalog/trackIndex";

const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;
const join = (...parts: string[]) => parts.filter(Boolean).join(" · ");

/** "6 modules · 24 items"; only what the public outline delivers is counted. */
const scope = ({ modules, lessons, problems }: IndexOutline) =>
   join(modules.length ? plural(modules.length, "module") : "", lessons + problems ? plural(lessons + problems, "item") : "");

/** Concise access or availability note for the card footer. */
function accessNote(outline: IndexOutline | null): string {
   if (!outline) return "Outline temporarily unavailable";
   if (outline.modules.length === 0) return "Nothing published yet";
   const { free, premium } = outline.access;
   if (premium === 0) return free > 0 ? `${free} free` : "Nothing published yet";
   return join(free > 0 ? `${free} free` : "", `${premium} Premium`);
}

function TrackEntry({ track }: { track: IndexTrack }) {
   const headingId = `track-${track.id.replace(/\W/g, "-")}`;
   const counts = track.outline ? scope(track.outline) : "";
   const { family, shortLabel } = trackIdentityOfHref(track.href);
   return (
      <li className="flex">
         <article
            aria-labelledby={headingId}
            data-track={family}
            className="group relative flex w-full flex-col overflow-hidden rounded-[14px] border border-border bg-[var(--reader-paper)] p-5 transition-micro hover:border-[var(--track-ink)]/55 hover:shadow-sm has-[a:focus-visible]:outline-2 has-[a:focus-visible]:outline-offset-2 has-[a:focus-visible]:outline-ring md:p-6"
         >
            <p aria-hidden="true" className="-mx-5 -mt-5 mb-4 flex items-center gap-2 bg-[var(--track-tint)] px-5 py-3 text-supporting font-semibold text-[var(--track-ink)] md:-mx-6 md:-mt-6 md:px-6">
               <span className="size-2.5 rounded-full bg-[var(--track-mark)]" />
               {shortLabel ?? "Track"}
            </p>
            {counts ? (
               <p className="m-0 text-xs font-medium tracking-[0.06em] text-muted-foreground uppercase tabular-nums">{counts}</p>
            ) : null}
            <h2 id={headingId} className={`m-0 text-subsection text-balance ${counts ? "mt-2" : ""}`}>
               <PendingLink
                  href={track.href}
                  stretched
                  aria-label={`Open ${track.title}`}
                  className="text-foreground outline-none transition-micro after:absolute after:inset-0 group-hover:text-[var(--track-ink)]"
               >
                  {track.title}
               </PendingLink>
            </h2>
            {track.summary ? (
               <p className="mt-2.5 mb-0 text-supporting leading-relaxed text-pretty text-muted-foreground">{track.summary}</p>
            ) : null}
            <div className="mt-auto pt-5">
               <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-border/60 pt-4 text-supporting">
                  <span className="text-muted-foreground tabular-nums">{accessNote(track.outline)}</span>
                  <span aria-hidden="true" className="ml-auto inline-flex items-center gap-1.5 font-medium text-[var(--track-ink)]">
                     Open Track
                     <ArrowRight className="size-4 transition-transform duration-200 ease-standard group-hover:translate-x-0.5" />
                  </span>
               </div>
            </div>
         </article>
      </li>
   );
}

/** The published Tracks as a scannable selector grid, or one truthful sentence in their place (P8-NAV-01). */
export function TracksIndex({ index }: { index: TracksIndexData }) {
   if (index.status !== "ok") {
      return (
         <p role="status" className="m-0 rounded-xl border border-border bg-[var(--reader-paper)] px-6 py-10 text-center text-body text-muted-foreground">
            {index.status === "empty" ? "No Tracks are published yet." : "The Tracks are temporarily unavailable. Please try again later."}
         </p>
      );
   }
   return (
      <ul role="list" className="m-0 grid list-none grid-cols-1 gap-4 p-0 md:grid-cols-2 md:gap-5">
         {index.tracks.map((track) => (
            <TrackEntry key={track.id} track={track} />
         ))}
      </ul>
   );
}
