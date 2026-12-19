"use client";

import { ArrowRight } from "lucide-react";
import { useEffect, useState, useSyncExternalStore } from "react";
import { PendingLink } from "@/components/navigation/PendingLink";
import { itemStateAvailable } from "@/components/prepare/reader/itemStateAvailable";
import { useAuth } from "@/hooks/use-auth";
import { catalogHref } from "@/lib/catalog/routes";
import { trackIdentity } from "@/lib/catalog/trackFamily";
import { chooseContinue, type ContinueChoice } from "@/lib/home/continue";
import { createPrepClient, type PrepClient } from "@/lib/prep/client";
import { loadSearchIndex } from "@/lib/search/indexClient";
import { createClient } from "@/lib/supabase/client";

async function sessionToken(): Promise<string | null> {
   const { data } = await createClient().auth.getSession();
   return data.session?.access_token ?? null;
}

/** Every completed item id; null where the list is not served, and then no Track progress is shown. */
async function completedIds(client: PrepClient): Promise<Set<string> | null> {
   const ids = new Set<string>();
   for (let offset = 0; ; ) {
      const page = await client.getCompleted({ limit: 100, offset });
      if (page.status !== "ok") return null;
      for (const { content_id } of page.data.items) ids.add(content_id);
      offset += page.data.items.length;
      if (page.data.items.length === 0 || offset >= page.data.total) return ids;
   }
}

const unchanging = () => () => {};
/** A stored Supabase session, possibly in numbered parts: enough to hold the card's place before sign-in is confirmed. */
const hasSessionCookie = () => /(?:^|; )sb-[^=;]*-auth-token(?:\.\d+)?=/.test(document.cookie);

/** `choice` undefined while the signed-in reads are pending; null when there is nothing to offer. */
async function read(apiUrl: string): Promise<ContinueChoice | null> {
   const client = createPrepClient({ baseUrl: apiUrl, getAccessToken: sessionToken });
   if (!(await itemStateAvailable(apiUrl, client))) return null;
   const recent = await client.getRecent({ limit: 5 });
   if (recent.status !== "ok") throw new Error(`recent: ${recent.status}`);
   if (recent.data.items.length === 0) return null;
   const [index, completed] = await Promise.all([loadSearchIndex(), completedIds(client)]);
   const isCompleted = async (id: string) => {
      const state = await client.getItemState(id);
      return state.status === "ok" ? state.data.completed_at !== null : null;
   };
   return chooseContinue(recent.data.items, index, isCompleted, completed);
}

const SHELL = "mx-auto w-full max-w-5xl px-4 pt-10 md:px-6";
// The card's height is held while the reads run, so the Tracks below do not move when it arrives (§5.2).
const BOX = "flex min-h-60 flex-col gap-4 rounded-2xl border border-border bg-card p-5 md:min-h-40 md:flex-row md:items-center md:justify-between md:p-7";

/** The homepage's way back to the learner's last Lesson or Problem (FE-3 §5.2). Nothing at all for a signed-out visitor. */
export function ContinueCard({ apiUrl }: { apiUrl: string }) {
   const { user, loading } = useAuth();
   const owner = user?.email;
   const returning = useSyncExternalStore(unchanging, hasSessionCookie, () => false);
   const [answer, setAnswer] = useState<{ owner: string; choice: ContinueChoice | null }>();

   useEffect(() => {
      if (!owner) return;
      let live = true;
      read(apiUrl)
         .catch((error) => {
            console.error("Continue card:", error);
            return null;
         })
         .then((choice) => {
            if (live) setAnswer({ owner, choice });
         });
      return () => {
         live = false;
      };
   }, [apiUrl, owner]);

   // A visitor with no stored session never sees a place held that then collapses.
   if (loading ? !returning : !owner) return null;
   if (!owner || answer?.owner !== owner) {
      return (
         <div className={SHELL} aria-hidden="true" data-continue-pending>
            <div className={BOX} />
         </div>
      );
   }
   const { choice } = answer;
   if (!choice) return null;

   const { row, track, eyebrow, position, progress } = choice;
   const identity = track ? trackIdentity(track.slug) : null;
   const href = row ? row.href : catalogHref(`track.${track!.slug}`)!;
   const action = !row ? "Open the Track" : row.type === "problem" ? "Continue practising" : "Continue reading";
   return (
      <section aria-label="Continue learning" data-track={identity?.family} className={SHELL}>
         <div className={BOX}>
            <div className="min-w-0">
               <p className="m-0 flex flex-wrap items-center gap-2 text-xs font-bold tracking-[0.08em] text-muted-foreground uppercase">
                  {eyebrow}
                  {track && identity ? (
                     <span className="rounded-full bg-[var(--track-tint)] px-2.5 py-1 tracking-normal text-[var(--track-ink)] normal-case">{identity.shortLabel ?? track.title}</span>
                  ) : null}
               </p>
               <h2 className="m-0 mt-2 text-section text-balance">{row ? row.title : track!.title}</h2>
               {position ? <p className="m-0 mt-1 text-supporting text-muted-foreground">{position}</p> : null}
               {progress ? (
                  <div className="mt-3 flex items-center gap-3">
                     <div
                        role="progressbar"
                        aria-label="Track progress"
                        aria-valuemin={0}
                        aria-valuemax={progress.total}
                        aria-valuenow={progress.done}
                        aria-valuetext={`${progress.done} of ${progress.total} steps completed`}
                        className="h-1.5 w-40 overflow-hidden rounded-full bg-border"
                     >
                        <div className="h-full bg-[var(--track-mark)]" style={{ width: `${(100 * progress.done) / progress.total}%` }} />
                     </div>
                     <span aria-hidden="true" className="text-supporting text-muted-foreground tabular-nums">
                        {progress.done} of {progress.total}
                     </span>
                  </div>
               ) : null}
            </div>
            <PendingLink
               href={href}
               className="relative inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-full bg-foreground px-6 text-supporting font-medium text-background transition-micro hover:bg-foreground/90"
            >
               {action}
               <ArrowRight aria-hidden="true" className="size-4" />
            </PendingLink>
         </div>
      </section>
   );
}
