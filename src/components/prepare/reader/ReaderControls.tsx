"use client";

import { Bookmark, CheckCircle2, Circle } from "lucide-react";
import { createPortal } from "react-dom";
import { useReaderHeaderSlot } from "@/components/reader/readerState";
import type { StoryApiProps } from "@/components/prepare/stories/useStoryClient";
import { Button } from "@/components/ui/button";
import { SaveStatus } from "@/components/ui/save-status";
import { useLearnerDataGeneration } from "@/hooks/use-session-owner";
import { celebrateCompletion } from "@/lib/celebrate";
import { cn } from "@/lib/utils";
import { ItemNote } from "./ItemNote";
import { useReaderItem, type ReaderField } from "./useReaderItem";

interface Props extends StoryApiProps {
   /** The item's `type.slug` ID, `lesson.…` or `problem.…`. */
   contentId: string;
}

/**
 * "Mark complete" (with a confetti burst when it completes the item), "Bookmark" and a private note for a signed-in learner on a Lesson or Problem, with the last visit recorded on open.
 * The controls and the note share one item state and its version (`useReaderItem`).
 * It renders nothing (the same markup as before M2) until the browser has a session and the server says item state is on;
 * once shown, the buttons keep their size while the state loads, so nothing moves when it arrives.
 */
export function ReaderControls(props: Props) {
   // Another account, or a Delete all in another tab, starts the reader from nothing: no state or draft carries over.
   const generation = useLearnerDataGeneration();
   return <Controls key={generation} reopened={generation > 0} {...props} />;
}

/** `reopened` is the page already open when that happened: it is read again, and no new visit is recorded for it. */
function Controls({ contentId, reopened, ...api }: Props & { reopened: boolean }) {
   const { view, save, pending, toggle, retry, writeNote, readLatest } = useReaderItem(contentId, api, !reopened);
   // From 768 px the bookmark sits in the reader header (FE-3 §7.3); the state stays here, shared with the rest.
   const header = useReaderHeaderSlot();
   if (view.kind === "hidden") return null;

   const state = view.kind === "ready" ? view.state : null;
   const kind = contentId.startsWith("problem.") ? "Problem" : "Lesson";
   const marks: { field: ReaderField; label: string; on: boolean; Icon: typeof Circle }[] = [
      { field: "completed", label: "Mark complete", on: Boolean(state?.completed_at), Icon: state?.completed_at ? CheckCircle2 : Circle },
      { field: "bookmarked", label: "Bookmark", on: Boolean(state?.bookmarked_at), Icon: Bookmark },
   ];

   return (
      <>
         <div role="group" aria-label={`${kind} actions`} data-reader-controls="" className="mt-6 flex flex-wrap items-center gap-x-3 gap-y-2">
            {marks.map(({ field, label, on, Icon }) => {
               const button = (
                  <Button
                     key={field}
                     type="button"
                     variant="outline"
                     aria-pressed={on}
                     aria-disabled={view.kind !== "ready" || pending.has(field)}
                     aria-busy={view.kind === "loading" || pending.has(field)}
                     disabled={view.kind !== "ready"}
                     onClick={(event) => {
                        const button = event.currentTarget;
                        void toggle(field).then((completed) => (completed ? celebrateCompletion(button) : undefined));
                     }}
                     className={cn("min-h-11 px-4 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none", on && "border-primary bg-accent font-semibold")}
                  >
                     <Icon aria-hidden="true" className={cn(on && field === "bookmarked" && "fill-current")} />
                     <span className={field === "bookmarked" && header ? "sr-only" : undefined}>{label}</span>
                  </Button>
               );
               return field === "bookmarked" && header ? createPortal(button, header, field) : button;
            })}
            <SaveStatus status={view.kind === "failed" ? "error" : save.status} message={view.kind === "failed" ? "Couldn't load your saved state." : save.message} />
            {view.kind === "failed" ? (
               <Button type="button" variant="ghost" onClick={retry} className="min-h-11">
                  Try again
               </Button>
            ) : null}
         </div>
         {state ? <ItemNote kind={kind} state={state} writeNote={writeNote} readLatest={readLatest} /> : null}
      </>
   );
}
