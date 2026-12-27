"use client";

import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { flushSync } from "react-dom";
import { ChevronDown } from "lucide-react";
import { inertPage } from "@/lib/inertPage";
import { DEPTH_CHOICES, DEPTH_LABELS, DEPTH_STORAGE_KEY, depthNames, parseDepthChoice, visibleAt, type DepthChoice } from "@/lib/reader/depth";
import type { DepthPlan } from "@/lib/reader/depthPlan";
import { cn } from "@/lib/utils";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { useMediaQuery } from "./readerState";

/*
 * The reading-depth control (RD-1 §1–3): Essentials / + Depth / + Reference at the left end of the reader bar.
 * Depth only ever hides — the order of the page never changes. Without JavaScript, in print and for search
 * engines everything renders: the pre-paint script sets data-depth on <html> and only then does the stylesheet
 * hide; once this controller is up, hiding moves to hidden=until-found so find-in-page still reaches the text
 * and beforematch can open the depth the match needs.
 */

/** The tag a hidden part's band reads in rows and on this page (RD-1 §3): neutral grey, never gold — gold is Premium's. */
const BAND_TAG: Record<DepthChoice, string> = { essentials: "", depth: "+ Depth", reference: "+ Ref" };

const RADIO =
   "inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-md px-2.5 text-supporting font-medium text-muted-foreground transition-micro hover:bg-muted hover:text-foreground aria-checked:bg-muted aria-checked:text-foreground md:min-h-9";

/** The chapters of the plan that show anything at a choice. */
function visibleChapters(plan: DepthPlan, choice: DepthChoice): Set<string> {
   const ids = new Set<string>();
   for (const part of plan.parts) if (visibleAt(part.depth, choice)) ids.add(part.chapterId);
   // A chapter with no hideable parts at all still shows.
   for (const chapter of plan.chapters) if (!plan.parts.some((part) => part.chapterId === chapter.id)) ids.add(chapter.id);
   return ids;
}

function partElements(): HTMLElement[] {
   return [...document.querySelectorAll<HTMLElement>("[data-reader] [data-depth-part]")];
}

/**
 * The hidden-run rows (RD-1 §3): each run of consecutive hidden parts collapses into one dashed row naming the
 * parts, their count and words, with the button that shows the band the whole run needs. Rows are the controller's
 * own DOM — never inside React's tree — and are rebuilt on every change.
 */
function rebuildRows(plan: DepthPlan, choice: DepthChoice, show: (next: DepthChoice) => void) {
   for (const row of document.querySelectorAll("[data-depth-row]")) row.remove();
   const byId = new Map(plan.parts.map((part) => [part.id, part]));
   const elements = partElements();
   let run: { element: HTMLElement; part: NonNullable<ReturnType<typeof byId.get>> }[] = [];
   const flush = () => {
      if (run.length === 0) return;
      const needed = run.reduce<DepthChoice>((deepest, { part }) => (part.depth === "reference" || deepest === "reference" ? "reference" : part.depth === "depth" || deepest === "depth" ? "depth" : "essentials"), "essentials");
      const words = run.reduce((total, { part }) => total + part.words, 0);
      const row = document.createElement("div");
      row.dataset.depthRow = "";
      row.className = "mt-8 rounded-md border border-dashed border-border px-4 py-3 text-supporting text-muted-foreground";
      const tag = document.createElement("span");
      tag.className = "mr-2 inline-block rounded-sm border border-border px-1.5 py-0.5 text-xs font-semibold text-muted-foreground";
      tag.textContent = BAND_TAG[needed];
      const titles = document.createElement("span");
      titles.textContent = run.map(({ part }) => part.title).join(" · ");
      const count = document.createElement("span");
      count.className = "ml-2";
      count.textContent = `${run.length} ${run.length === 1 ? "part" : "parts"} hidden, about ${words} words`;
      const button = document.createElement("button");
      button.type = "button";
      button.className = "ml-3 inline-flex min-h-11 cursor-pointer items-center rounded-md px-2 font-medium text-foreground underline underline-offset-4 md:min-h-9";
      button.textContent = `Show ${DEPTH_LABELS[needed]}`;
      button.addEventListener("click", () => show(needed));
      row.append(tag, titles, count, button);
      run[0].element.before(row);
      run = [];
   };
   for (const element of elements) {
      const part = byId.get(element.dataset.depthPart ?? "");
      const hidden = part ? !visibleAt(part.depth, choice) : false;
      if (part && hidden) run.push({ element, part });
      else flush();
   }
   flush();
}

/** hidden=until-found on exactly the hidden parts, so the browser's own find-in-page reaches them (RD-1 §3). */
function applyUntilFound(plan: DepthPlan, choice: DepthChoice) {
   const byId = new Map(plan.parts.map((part) => [part.id, part]));
   for (const element of partElements()) {
      const part = byId.get(element.dataset.depthPart ?? "");
      if (part && !visibleAt(part.depth, choice)) element.setAttribute("hidden", "until-found");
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
      anchor.classList.remove("opacity-60");
      if (!chapter) continue;
      const parts = plan.parts.filter((part) => part.chapterId === chapter.id);
      if (parts.length === 0 || parts.some((part) => visibleAt(part.depth, choice))) continue;
      const needed = parts.reduce<DepthChoice>((shallowest, part) => {
         const order: DepthChoice[] = ["essentials", "depth", "reference"];
         return order.indexOf(part.depth) < order.indexOf(shallowest) ? part.depth : shallowest;
      }, "reference");
      anchor.classList.add("opacity-60");
      const tag = document.createElement("span");
      tag.dataset.depthTag = "";
      tag.className = "ml-1 rounded-sm border border-border px-1 text-xs text-muted-foreground";
      tag.textContent = BAND_TAG[needed];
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

function SheetRows({ plan, choice, choose }: { plan: DepthPlan; choice: DepthChoice; choose: (next: DepthChoice) => void }) {
   const names = depthNames(plan.minutes);
   const descriptions: Record<DepthChoice, string> = {
      essentials: "The core read: the problem, what it must do, the design and its trade-offs.",
      depth: "Essentials, plus the deeper material: deep dives, assumptions, evaluation.",
      reference: "Everything, including the reference material: clarifications, hints, rubrics.",
   };
   return (
      <div role="radiogroup" aria-label="Depth" className="flex flex-col gap-1 px-2 pb-6">
         {DEPTH_CHOICES.map((band) => (
            <button
               key={band}
               type="button"
               role="radio"
               aria-checked={choice === band}
               aria-label={names[band]}
               onClick={() => choose(band)}
               className="flex min-h-11 cursor-pointer flex-col items-start rounded-md px-4 py-3 text-left transition-micro hover:bg-muted aria-checked:bg-muted"
            >
               <span className="flex w-full items-baseline justify-between text-body font-medium text-foreground">
                  {DEPTH_LABELS[band]}
                  <span className="text-supporting text-muted-foreground">{band === "essentials" ? `${plan.minutes.essentials} min` : `+${plan.additions[band]} min`}</span>
               </span>
               <span className="mt-0.5 text-supporting text-muted-foreground">{descriptions[band]}</span>
            </button>
         ))}
      </div>
   );
}

/** The pre-paint adoption's DOM half, module-level so the compiler's immutability rule does not fire: read the stored choice the inline script recorded, and mark that JavaScript now owns the hiding. */
function adoptPrepaint(): DepthChoice | null {
   const stored = parseDepthChoice(document.documentElement.dataset.depth ?? null);
   document.documentElement.dataset.depthJs = "";
   return stored;
}

/** Apply a depth to the page: the html record, until-found hiding, the rows, the marks and the polite announcement. */
function applyToPage(plan: DepthPlan, next: DepthChoice, previous: DepthChoice, show: (choice: DepthChoice) => void) {
   document.documentElement.dataset.depth = next;
   applyUntilFound(plan, next);
   rebuildRows(plan, next, show);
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

/**
 * The control itself. `plan` is serializable and server-computed; everything dynamic is this component's own DOM
 * work, so the page renders whole for crawlers, print and no-JavaScript readers.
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

   /** A choice the reader makes — in the radios, the sheet or a row's Show button: remembered in the preference. */
   function userChoose(next: DepthChoice) {
      if (next === choice) return;
      const anchor = anchorChapter(plan);
      flushSync(() => setChoice(next));
      applyToPage(plan, next, choice, userChoose);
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
      // Through the sheet's own close, never a bare state write: the page's inertness must be released with it
      // or the trigger the focus returns to stays unreachable.
      sheetChange(false);
   }

   /** A reveal for this visit only — a hash or a find-in-page match into a hidden part; the preference stays. */
   function visitReveal(needed: DepthChoice) {
      if (visibleAt(needed, choice)) return;
      const anchor = anchorChapter(plan);
      flushSync(() => setChoice(needed));
      applyToPage(plan, needed, choice, userChoose);
      void anchor;
   }

   // Once, at mount: adopt the pre-paint record. Later changes write it themselves.
   useLayoutEffect(() => {
      const stored = adoptPrepaint();
      if (stored && stored !== "essentials") {
         // eslint-disable-next-line react-hooks/set-state-in-effect
         setChoice(stored);
      } else {
         applyUntilFound(plan, "essentials");
         rebuildRows(plan, "essentials", userChoose);
      }
      setMounted(true);
      // eslint-disable-next-line react-hooks/exhaustive-deps
   }, []);

   // Rebuild the page-side DOM after every state change past mount.
   useLayoutEffect(() => {
      if (!mounted) return;
      applyUntilFound(plan, choice);
      rebuildRows(plan, choice, userChoose);
      markOnThisPage(plan, choice);
      // eslint-disable-next-line react-hooks/exhaustive-deps
   }, [choice, mounted]);

   useEffect(() => {
      // A hash into a hidden part opens the depth it needs for this visit only; the stored preference stays (RD-1 §3).
      const onHash = () => {
         const id = decodeURIComponent(window.location.hash.slice(1));
         if (!id) return;
         const target = document.getElementById(id);
         const wrapper = target?.closest<HTMLElement>("[data-depth-part]");
         if (!wrapper) return;
         const part = plan.parts.find((candidate) => candidate.id === wrapper.dataset.depthPart);
         if (!part || visibleAt(part.depth, choice)) return;
         visitReveal(part.depth);
         window.requestAnimationFrame(() => target?.scrollIntoView({ block: "start" }));
      };
      // Find-in-page: the browser reveals the until-found element itself and fires beforematch on it (capture —
      // the event does not bubble); the depth opens for the visit so the match is not alone in a hidden run.
      const onMatch = (event: Event) => {
         const wrapper = (event.target as Element).closest?.("[data-depth-part]");
         const part = wrapper ? plan.parts.find((candidate) => candidate.id === (wrapper as HTMLElement).dataset.depthPart) : null;
         if (part && !visibleAt(part.depth, choice)) visitReveal(part.depth);
      };
      window.addEventListener("hashchange", onHash);
      document.addEventListener("beforematch", onMatch, { capture: true });
      return () => {
         window.removeEventListener("hashchange", onHash);
         document.removeEventListener("beforematch", onMatch, { capture: true });
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
   }, [choice]);

   useEffect(() => () => release.current?.(), []);

   function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
      const step = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[event.key];
      if (!step) return;
      event.preventDefault();
      const next = DEPTH_CHOICES[(DEPTH_CHOICES.indexOf(choice) + step + DEPTH_CHOICES.length) % DEPTH_CHOICES.length];
      const group = event.currentTarget;
      userChoose(next);
      window.requestAnimationFrame(() => group.querySelector<HTMLElement>(`[data-depth-option="${next}"]`)?.focus({ preventScroll: true }));
   }

   function sheetChange(next: boolean) {
      release.current?.();
      release.current = next ? inertPage() : undefined;
      setOpen(next);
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
                  <SheetRows plan={plan} choice={choice} choose={userChoose} />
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
                     {DEPTH_LABELS[band]}
                     <span aria-hidden="true" className="text-xs text-muted-foreground">
                        {band === "essentials" ? `${plan.minutes.essentials}m` : `+${plan.additions[band]}m`}
                     </span>
                  </button>
               ))}
            </div>
         )}
      </>
   );
}
