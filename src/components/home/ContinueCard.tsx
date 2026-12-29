"use client";

import { ArrowRight } from "lucide-react";
import { useEffect, useState, useSyncExternalStore } from "react";
import { PendingLink } from "@/components/navigation/PendingLink";
import { ProgressBar } from "@/components/track/ProgressBar";
import { itemStateAvailable } from "@/components/prepare/reader/itemStateAvailable";
import { useAuth } from "@/hooks/use-auth";
import { catalogHref } from "@/lib/catalog/routes";
import { trackIdentity } from "@/lib/catalog/trackFamily";
import { chooseContinue, type ContinueChoice } from "@/lib/home/continue";
import { createPrepClient } from "@/lib/prep/client";
import type { ItemState } from "@/lib/prep/types";
import { useDataDeletions } from "@/lib/prep/dataDeleted";
import { completedList } from "@/components/track/completionCache";
import { learnerOf } from "@/components/track/learnerOf";
import { loadSearchIndex } from "@/lib/search/indexClient";
import { createClient } from "@/lib/supabase/client";

async function sessionToken(): Promise<string | null> {
   const { data } = await createClient().auth.getSession();
   return data.session?.access_token ?? null;
}

const unchanging = () => () => {};
/** A stored Supabase session, possibly in numbered parts: enough to hold the card's place before sign-in is confirmed. */
const hasSessionCookie = () => /(?:^|; )sb-[^=;]*-auth-token(?:\.\d+)?=/.test(document.cookie);

/** `choice` undefined while the signed-in reads are pending; null when there is nothing to offer. */
async function read(apiUrl: string): Promise<ContinueChoice | null> {
   const token = await sessionToken();
   if (!token) return null;
   // Every read goes as the learner the card began with, so another account's state is never mixed in.
   const choice = await choose(apiUrl, createPrepClient({ baseUrl: apiUrl, getAccessToken: async () => token }), token);
   // And if another account has signed in meanwhile, what was read for the earlier one is not offered.
   return learnerOf(await sessionToken()) === learnerOf(token) ? choice : null;
}

async function choose(apiUrl: string, client: ReturnType<typeof createPrepClient>, token: string): Promise<ContinueChoice | null> {
   if (!(await itemStateAvailable(apiUrl, client))) return null;
   // The card offers the newest visited Lesson or Problem, but the recent list is newest-first across every item
   // type: Knowledge visits fill it too. Read page by page until a step appears, so a run of Knowledge visits newer
   // than an unfinished step cannot hide the card — bounded at four pages, beyond which nothing is offered rather
   // than read on.
   const rows: ItemState[] = [];
   let total = 1;
   for (let pages = 0; rows.length < total && pages < 4 && !rows.some(({ content_id }) => content_id.startsWith("lesson.") || content_id.startsWith("problem.")); pages += 1) {
      const recent = await client.getRecent({ limit: 5, offset: rows.length });
      if (recent.status !== "ok") throw new Error(`recent: ${recent.status}`);
      rows.push(...recent.data.items);
      total = recent.data.total;
      if (recent.data.items.length === 0) break;
   }
   if (rows.length === 0) return null;
   const [index, completed] = await Promise.all([loadSearchIndex(), completedList(client, token)]);
   const isCompleted = async (id: string) => {
      const state = await client.getItemState(id);
      return state.status === "ok" ? state.data.completed_at !== null : null;
   };
   return chooseContinue(rows, index, isCompleted, completed instanceof Set ? completed : null);
}

const SHELL = "mx-auto w-full max-w-5xl px-4 pt-10 md:px-6";
// The card's height is held while the reads run, so the Tracks below do not move when it arrives (§5.2).
const BOX = "flex min-h-60 flex-col gap-4 rounded-2xl border border-border bg-card p-5 md:min-h-40 md:flex-row md:items-center md:justify-between md:p-7";

/** The homepage's way back to the learner's last Lesson or Problem (FE-3 §5.2). Nothing at all for a signed-out visitor. */
export function ContinueCard({ apiUrl }: { apiUrl: string }) {
   const { user, loading } = useAuth();
   const owner = user?.email;
   const returning = useSyncExternalStore(unchanging, hasSessionCookie, () => false);
   const deletions = useDataDeletions();
   const [answer, setAnswer] = useState<{ owner: string; deletions: number; choice: ContinueChoice | null }>();

   useEffect(() => {
      if (!owner) return;
      let live = true;
      read(apiUrl)
         .catch((error) => {
            console.error("Continue card:", error);
            return null;
         })
         .then((choice) => {
            if (live) setAnswer({ owner, deletions, choice });
         });
      return () => {
         live = false;
      };
   }, [apiUrl, owner, deletions]);

   // A visitor with no stored session never sees a place held that then collapses.
   if (loading ? !returning : !owner) return null;
   if (!owner || answer?.owner !== owner || answer.deletions !== deletions) {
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
   const action = !row ? "Open the Track" : row.type === "problem" ? "Continue practicing" : "Continue reading";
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
                     <ProgressBar done={progress.done} total={progress.total} label="Track progress" className="w-40" />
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
