"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { flushSync } from "react-dom";
import { ChevronDown, Check } from "lucide-react";
import { inertPage } from "@/lib/inertPage";
import { DEPTH_CHOICES, DEPTH_LABELS, DEPTH_STORAGE_KEY, depthNames, parseDepthChoice, visibleAt, type DepthChoice } from "@/lib/reader/depth";
import type { DepthPlan } from "@/lib/reader/depthPlan";
import { cn } from "@/lib/utils";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { useMediaQuery } from "./readerState";

/*
 * The reading-depth control (RD-1 §1–3): Essentials / + Depth / + Reference at the left end of the reader bar.
 * Depth only ever hides — the order of the page never changes. The dashed rows are server-rendered in place and
 * the stylesheet alone decides which rows a depth shows, so the first paint is exact and nothing moves at mount;
 * this controller owns only the hidden=until-found attributes (find-in-page reaches hidden text), the On-this-page
 * marks, the announcements and the choices themselves.
 */

/** The tag a hidden part's band reads in rows and on this page (RD-1 §3): neutral grey, never gold — gold is Premium's. */
const BAND_TAG: Record<DepthChoice, string> = { essentials: "", depth: "+ Depth", reference: "+ Ref" };

const RADIO =
   "inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-md border border-transparent px-2.5 text-supporting font-medium text-muted-foreground transition-micro hover:bg-muted hover:text-foreground aria-checked:border-border aria-checked:bg-muted aria-checked:font-bold aria-checked:text-foreground md:min-h-9";

/** The chapters of the plan that show anything at a choice. */
function visibleChapters(plan: DepthPlan, choice: DepthChoice): Set<string> {
   const ids = new Set<string>();
   for (const chapter of plan.chapters) if (visibleAt(chapter.band, choice)) ids.add(chapter.id);
   return ids;
}

function depthElements(): HTMLElement[] {
   return [...document.querySelectorAll<HTMLElement>("[data-reader] [data-depth]")];
}

/** hidden=until-found on exactly the hidden parts and chapters, so find-in-page reaches them (RD-1 §3). The DOM
    carries each element's own band in data-depth, so this never re-derives membership from the plan. */
function applyUntilFound(choice: DepthChoice) {
   for (const element of depthElements()) {
      const band = parseDepthChoice(element.dataset.depth ?? null);
      if (band && !visibleAt(band, choice)) element.setAttribute("hidden", "until-found");
      else element.removeAttribute("hidden");
   }
}

/** On this page (RD-1 §3): hidden chapters muted, tagged with the band they need; the click itself is the hash the
    reveal rule already opens. Direct DOM, like the rows — the nav is server-rendered and never re-rendered. */
function markOnThisPage(plan: DepthPlan, choice: DepthChoice) {
   for (const anchor of document.querySelectorAll<HTMLAnchorElement>('nav[aria-label="On this page"] a[href^="#"]')) {
      const id = decodeURIComponent(anchor.hash.slice(1));
      const chapter = plan.chapters.find((candidate) => candidate.id === id);
      anchor.querySelector("[data-depth-tag]")?.remove();
      // Muted without colour or opacity: the entries already render in the muted ink, and any opacity cut
      // fails WCAG contrast (axe on the validation) — italic de-emphasises and the band tag carries the signal.
      anchor.classList.remove("italic");
      if (!chapter || visibleAt(chapter.band, choice)) continue;
      anchor.classList.add("italic");
      const tag = document.createElement("span");
      tag.dataset.depthTag = "";
      tag.className = "ml-1 inline-block whitespace-nowrap rounded-sm border border-border px-1 text-xs text-muted-foreground";
      tag.textContent = BAND_TAG[chapter.band];
      anchor.append(tag);
   }
}

/** The chapter heading nearest the top of the viewport, for the anchored change (RD-1 §1). */
function anchorChapter(plan: DepthPlan): { id: string; top: number } | null {
   let best: { id: string; top: number } | null = null;
   for (const chapter of plan.chapters) {
      const element = document.getElementById(chapter.id);
      if (!element) continue;
      const top = element.getBoundingClientRect().top;
      if (best === null || Math.abs(top) < Math.abs(best.top)) best = { id: chapter.id, top };
   }
   return best;
}

/** The depth a hash target needs, or null when it already shows: the part it sits in, or — for a chapter target,
    the chapter itself — the shallowest band that shows any of it (integrator 8126617936 point 3). */
function neededForHash(plan: DepthPlan, target: HTMLElement, choice: DepthChoice): DepthChoice | null {
   const wrapper = target.closest<HTMLElement>("[data-depth-part]");
   if (wrapper) {
      const part = plan.parts.find((candidate) => candidate.id === wrapper.dataset.depthPart);
      if (part && !visibleAt(part.depth, choice)) return part.depth;
      return null;
   }
   const section = target.closest<HTMLElement>("section[id]");
   const chapter = section ? plan.chapters.find((candidate) => candidate.id === section.id) : undefined;
   if (chapter && !visibleAt(chapter.band, choice)) return chapter.band;
   return null;
}

/** The hash's id, or empty when it is malformed — decodeURIComponent throws on a lone percent, and a broken
    fragment must never take the reader down with it (Devin Review on 2f255d1). */
function hashTargetId(): string {
   try {
      return decodeURIComponent(window.location.hash.slice(1));
   } catch {
      return "";
   }
}

/** The addition label beside a deeper band (integrator 8133072097): the rounded minutes where they are at least
    one, "<1" where the addition has parts yet rounds away, and null where the band adds nothing at all — the bar
    then drops the minutes and the sheet says "Nothing more on this page"; never "+0". */
function additionLabel(plan: DepthPlan, band: DepthChoice, unit: string): string | null {
   if (plan.additions[band] > 0) return `+${plan.additions[band]}${unit}`;
   return plan.adds[band] ? `<1${unit}` : null;
}

function SheetRows({ plan, choice, choose, onKeyDown }: { plan: DepthPlan; choice: DepthChoice; choose: (next: DepthChoice) => void; onKeyDown: (event: KeyboardEvent<HTMLDivElement>) => void }) {
   const names = depthNames(plan.minutes);
   const descriptions: Record<DepthChoice, string> = {
      essentials: "The core read: the problem, what it must do, the design and its trade-offs.",
      depth: "Essentials, plus the deeper material: deep dives, assumptions, evaluation.",
      reference: "Everything, including the reference material: clarifications, hints, rubrics.",
   };
   return (
      <div role="radiogroup" aria-label="Depth" className="flex flex-col gap-1 px-2 pb-6" onKeyDown={onKeyDown}>
         {DEPTH_CHOICES.map((band) => (
            <button
               key={band}
               type="button"
               role="radio"
               aria-checked={choice === band}
               aria-label={names[band]}
               tabIndex={choice === band ? 0 : -1}
               data-depth-option={band}
               onClick={() => choose(band)}
               className="flex min-h-11 cursor-pointer flex-col items-start rounded-md border border-transparent px-4 py-3 text-left transition-micro hover:bg-muted aria-checked:border-border aria-checked:bg-muted"
            >
               <span className="flex w-full items-baseline justify-between text-body font-medium text-foreground">
                  <span className="inline-flex items-center gap-1.5">
                     {DEPTH_LABELS[band]}
                     {choice === band ? <Check aria-hidden="true" className="size-4" /> : null}
                  </span>
                  <span className="text-supporting text-muted-foreground">{band === "essentials" ? `${plan.minutes.essentials} min` : additionLabel(plan, band, " min") ?? "Nothing more on this page"}</span>
               </span>
               <span className="mt-0.5 text-supporting text-muted-foreground">{descriptions[band]}</span>
            </button>
         ))}
      </div>
   );
}

/** The mount adoption's DOM half, module-level so the compiler's immutability rule does not fire: reconcile the
    html record with the stored preference — never the other way round, because a visit-only reveal writes the
    record and the next Problem opened by a link must still read the preference (integrator 8126617936 point 9) —
    and mark that JavaScript now owns the hiding. */
function adoptPrepaint(): DepthChoice {
   let stored: DepthChoice | null = null;
   try {
      stored = parseDepthChoice(localStorage.getItem(DEPTH_STORAGE_KEY));
   } catch {
      // Storage can be refused; the choice then simply does not persist.
   }
   const adopted = stored ?? "essentials";
   document.documentElement.dataset.depth = adopted;
   document.documentElement.dataset.depthJs = "";
   return adopted;
}

/** Apply a depth to the page: the html record, until-found hiding, the On-this-page marks and the polite announcement.
    The rows need no work — the stylesheet reads the same record. */
function applyToPage(plan: DepthPlan, next: DepthChoice, previous: DepthChoice) {
   document.documentElement.dataset.depth = next;
   applyUntilFound(next);
   markOnThisPage(plan, next);
   const before = visibleChapters(plan, previous);
   const after = visibleChapters(plan, next);
   const gained = [...after].filter((id) => !before.has(id)).length;
   const bandNames: Record<DepthChoice, string> = { essentials: "Essentials", depth: "Essentials and Depth", reference: "Everything, including Reference" };
   const region = document.getElementById("depth-live");
   if (region) {
      region.textContent = "";
      window.requestAnimationFrame(() => {
         region.textContent = gained > 0 ? `Showing ${bandNames[next]}, ${gained} more ${gained === 1 ? "chapter" : "chapters"}.` : `Showing ${bandNames[next]}.`;
      });
   }
}

/** Focus the first element a Show button reveals: the row it stood on hides with the choice, and without a target
    the keyboard's focus falls to the body (integrator 8126617936 point 8). */
function focusRevealed(revealId: string) {
   const element = document.getElementById(revealId);
   if (!element) return;
   if (!element.hasAttribute("tabindex")) element.setAttribute("tabindex", "-1");
   element.focus({ preventScroll: true });
}

/**
 * The control itself. `plan` is serializable and server-computed; the page renders whole for crawlers, print and
 * no-JavaScript readers, and the rows are static server HTML the control never re-renders.
 */
export function DepthControl({ plan }: { plan: DepthPlan }) {
   // The first client render must match the server HTML, so the stored choice enters only after mount — the
   // pre-paint script has already hidden the right bands, so nothing moves.
   const [choice, setChoice] = useState<DepthChoice>("essentials");
   const [mounted, setMounted] = useState(false);
   const [open, setOpen] = useState(false);
   const release = useRef<() => void>(undefined);
   const phone = useMediaQuery("(min-width: 768px)") === false;
   const names = depthNames(plan.minutes);
   // The delegation listener and the effects read the current choice through refs, never a stale closure —
   // the rows are static and their Show buttons must reach the live choice (integrator 8126617936 point 1).
   const choiceRef = useRef<DepthChoice>("essentials");
   useEffect(() => {
      choiceRef.current = choice;
   });

   function sheetChange(next: boolean) {
      release.current?.();
      release.current = next ? inertPage() : undefined;
      setOpen(next);
   }

   /** A choice the reader makes — in the radios, the sheet or a row's Show button: remembered in the preference.
       Stable, reading the live choice through the ref: the delegated row listeners registered once never go stale
       (integrator 8126617936 point 1). */
   const userChoose = useCallback((next: DepthChoice, revealId?: string) => {
      const previous = choiceRef.current;
      if (next === previous) {
         // Still the preference: after a visit-only reveal the live band is deeper than the stored choice, so
         // picking that same band explicitly is a real decision and must be remembered (Devin Review on 2f255d1).
         try {
            localStorage.setItem(DEPTH_STORAGE_KEY, next);
         } catch {
            // A preference only.
         }
         if (revealId) focusRevealed(revealId);
         sheetChange(false);
         return;
      }
      const anchor = anchorChapter(plan);
      flushSync(() => setChoice(next));
      applyToPage(plan, next, previous);
      try {
         localStorage.setItem(DEPTH_STORAGE_KEY, next);
      } catch {
         // A preference only: where storage is refused the choice still holds for the page.
      }
      if (anchor) {
         const element = document.getElementById(anchor.id);
         if (element) {
            const drift = element.getBoundingClientRect().top - anchor.top;
            if (Math.abs(drift) > 4) window.scrollBy({ top: drift, behavior: "instant" });
         }
      }
      if (revealId) focusRevealed(revealId);
      // Through the sheet's own close, never a bare state write: the page's inertness must be released with it
      // or the trigger the focus returns to stays unreachable.
      sheetChange(false);
   }, [plan]);

   /** A reveal for this visit only — a hash or a find-in-page match into a hidden part; the preference stays. */
   const visitReveal = useCallback((needed: DepthChoice) => {
      const previous = choiceRef.current;
      if (visibleAt(needed, previous)) return;
      flushSync(() => setChoice(needed));
      applyToPage(plan, needed, previous);
   }, [plan]);

   // Once, at mount: adopt the stored preference, reconcile the hiding, then open whatever the hash needs.
   useLayoutEffect(() => {
      const adopted = adoptPrepaint();
      applyUntilFound(adopted);
      if (adopted !== "essentials") {
         // eslint-disable-next-line react-hooks/set-state-in-effect
         setChoice(adopted);
      }
      markOnThisPage(plan, adopted);
      setMounted(true);
      // A hash into a hidden part on a fresh load opens the depth it needs for this visit only (point 2):
      // the same rule as a hashchange, run once because hashchange never fires for the arrival itself.
      const id = hashTargetId();
      const target = id ? document.getElementById(id) : null;
      if (target instanceof HTMLElement) {
         const needed = neededForHash(plan, target, adopted);
         if (needed) {
            visitReveal(needed);
            window.requestAnimationFrame(() => target.scrollIntoView({ block: "start" }));
         }
      }
      // eslint-disable-next-line react-hooks/exhaustive-deps
   }, []);

   // Keep the page-side marks in step after every state change past mount.
   useLayoutEffect(() => {
      if (!mounted) return;
      markOnThisPage(plan, choice);
      // eslint-disable-next-line react-hooks/exhaustive-deps
   }, [choice, mounted]);

   useEffect(() => {
      // Chapters whose snapshots suspend stream in after the mount pass has run; whatever arrives late takes
      // the hiding of the current choice as it lands, or it would stand visible against the pre-paint record.
      const reader = document.querySelector("[data-reader]");
      const observer = reader
         ? new MutationObserver(() => applyUntilFound(choiceRef.current))
         : null;
      if (reader && observer) observer.observe(reader, { childList: true, subtree: true });
      // The rows are static server HTML: one delegated listener reads the Show button's band and target.
      const onClick = (event: MouseEvent) => {
         const button = (event.target as Element).closest?.("[data-depth-show]");
         if (!button) return;
         const band = parseDepthChoice((button as HTMLElement).dataset.depthShow ?? null);
         if (!band) return;
         userChoose(band, (button as HTMLElement).dataset.depthReveal);
      };
      // A hash into a hidden part opens the depth it needs for this visit only; the stored preference stays (RD-1 §3).
      const onHash = () => {
         const id = hashTargetId();
         if (!id) return;
         const target = document.getElementById(id);
         if (!(target instanceof HTMLElement)) return;
         const needed = neededForHash(plan, target, choiceRef.current);
         if (!needed) return;
         visitReveal(needed);
         window.requestAnimationFrame(() => target.scrollIntoView({ block: "start" }));
      };
      // Find-in-page: the browser reveals the until-found element itself and fires beforematch on it (capture —
      // the event does not bubble); the depth opens for the visit so the match is not alone in a hidden run.
      const onMatch = (event: Event) => {
         const element = event.target as Element;
         if (!(element instanceof HTMLElement)) return;
         const needed = neededForHash(plan, element, choiceRef.current) ?? parseDepthChoice(element.dataset.depth ?? null);
         if (needed && !visibleAt(needed, choiceRef.current)) visitReveal(needed);
      };
      document.addEventListener("click", onClick);
      window.addEventListener("hashchange", onHash);
      document.addEventListener("beforematch", onMatch, { capture: true });
      return () => {
         observer?.disconnect();
         document.removeEventListener("click", onClick);
         window.removeEventListener("hashchange", onHash);
         document.removeEventListener("beforematch", onMatch, { capture: true });
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
   }, [userChoose, visitReveal]);

   useEffect(() => () => release.current?.(), []);

   // Crossing 768 px with the sheet open unmounts the Sheet itself, so onOpenChange never fires and the page
   // would stay inert with no sheet to escape (Devin Review on 2f255d1): the release belongs to the sheet's
   // lifetime, not the control's.
   useEffect(() => {
      if (phone) return;
      release.current?.();
      release.current = undefined;
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setOpen(false);
   }, [phone]);

   function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
      const step = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[event.key];
      if (!step) return;
      event.preventDefault();
      const next = DEPTH_CHOICES[(DEPTH_CHOICES.indexOf(choice) + step + DEPTH_CHOICES.length) % DEPTH_CHOICES.length];
      const group = event.currentTarget;
      userChoose(next);
      window.requestAnimationFrame(() => group.querySelector<HTMLElement>(`[data-depth-option="${next}"]`)?.focus({ preventScroll: true }));
   }

   return (
      <>
         <span id="depth-live" role="status" aria-live="polite" className="sr-only" />
         {phone ? (
            <Sheet open={open} onOpenChange={sheetChange}>
               <SheetTrigger asChild>
                  <button
                     type="button"
                     aria-label={`Depth: ${names[choice]}`}
                     className="inline-flex min-h-11 cursor-pointer items-center gap-1 rounded-md px-3 text-supporting font-medium text-foreground transition-micro hover:bg-muted"
                  >
                     {DEPTH_LABELS[choice]}
                     <ChevronDown aria-hidden="true" className="size-4" />
                  </button>
               </SheetTrigger>
               <SheetContent side="bottom" className="max-h-[85dvh] gap-0 overflow-y-auto pb-[env(safe-area-inset-bottom)] motion-reduce:animate-none" aria-describedby={undefined}>
                  <SheetHeader className="border-b px-6 py-4 pr-16">
                     <SheetTitle className="text-body">Depth</SheetTitle>
                     <SheetDescription className="sr-only">How much of this problem to show.</SheetDescription>
                  </SheetHeader>
                  <SheetRows plan={plan} choice={choice} choose={userChoose} onKeyDown={onKeyDown} />
               </SheetContent>
            </Sheet>
         ) : (
            <div role="radiogroup" aria-label="Depth" className="flex items-center gap-0.5 rounded-md border border-border p-0.5 max-md:hidden" onKeyDown={onKeyDown}>
               {DEPTH_CHOICES.map((band) => (
                  <button
                     key={band}
                     type="button"
                     role="radio"
                     aria-checked={choice === band}
                     aria-label={names[band]}
                     tabIndex={choice === band ? 0 : -1}
                     data-depth-option={band}
                     onClick={() => userChoose(band)}
                     className={cn(RADIO)}
                  >
                     <span className="depth-label" data-depth-bold={DEPTH_LABELS[band]}>
                        {DEPTH_LABELS[band]}
                     </span>
                     <span aria-hidden="true" className="text-xs text-muted-foreground">
                        {band === "essentials" ? `${plan.minutes.essentials}m` : additionLabel(plan, band, "m")}
                     </span>
                  </button>
               ))}
            </div>
         )}
      </>
   );
}
