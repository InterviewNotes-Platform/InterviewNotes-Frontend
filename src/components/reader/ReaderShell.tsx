"use client";

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { PendingLink } from "@/components/navigation/PendingLink";
import { ListTree, Maximize, NotebookPen, PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { TrackDrawer } from "@/components/curriculum/TrackDrawer";
import { TrackSidebar } from "@/components/curriculum/TrackSidebar";
import { Footer } from "@/components/layout/Footer";
import type { StoryApiProps } from "@/components/prepare/stories/useStoryClient";
import { CompletionMarksProvider } from "@/components/track/CompletionMarks";
import { suppressTabBar } from "@/lib/tabBarSuppression";
import type { ContentsEntry } from "@/lib/catalog/lesson";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import type { TrackSidebarOutline } from "@/lib/catalog/outline";
import { trackIdentityOfHref } from "@/lib/catalog/trackFamily";
import { inertPage } from "@/lib/inertPage";
import { DEFAULT_READER_PREFS, initialReaderPrefs, readLiveReaderPrefs, writeReaderPrefs, type ReaderPrefs, type ReadSize } from "@/lib/reader/readerPrefs";
import type { DepthPlan } from "@/lib/reader/depthPlan";
import { readerOrientation, type ReaderAccess, type ReaderMode, type ReaderSurface } from "@/lib/reader/shellPolicy";
import { cn } from "@/lib/utils";
import { ReaderModeProvider, ToolsSheetProvider, useMediaQuery } from "./readerState";
import { PracticeCardsProvider } from "@/components/practice/CardPracticeEntry";
import { prepApiUrl } from "@/lib/prep-flag";
import { DepthControl } from "./DepthControl";
import { ReadingMenu } from "./ReadingMenu";
import { ChapterBar, OnThisPage } from "./ReadingPosition";

/** One shell per page, so the sidebar's id is fixed. */
const SIDEBAR_ID = "reader-track-sidebar";
/** The Margin Folio's breakpoint (§4.9): the tools sit beside the column from here, in a sheet below it. */
const MARGIN = "(min-width: 1280px)";
const TABLET = "(min-width: 768px)";
/** A heading this far down or higher is the section being read, held in place across a Focus change. */
const READING_LINE = 188;

const BAR_BUTTON =
   "inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-md px-3 text-supporting font-medium text-foreground transition-micro hover:bg-muted md:min-h-9";

export interface ReaderShellProps {
   /** From the API's answer for this caller; "locked" removes every piece of Track orientation (S-LSN-18). */
   access: ReaderAccess;
   surface: ReaderSurface;
   /** The home Track's outline; ignored on a locked page. */
   outline?: TrackSidebarOutline | null;
   /**
    * Extension point: page-supplied study tools, mounted in exactly one place (the margin from 1280 px, a sheet below it, none
    * in Read). Their state belongs in `useReaderToolState` (the tab-level store in the root layout), which outlives those
    * remounts and moves between reader pages.
    */
   tools?: ReactNode;
   /** False on a page that is not reading matter, such as a Module page: no Study/Read control. */
   modeControl?: boolean;
   /**
    * The Lesson and Problem layout (FE-3 §7.1): the Track panel from 1024 px, a drawer below it. Without it the rail starts
    * at 768 px, as on Knowledge and Module pages.
    */
   columns?: boolean;
   /** A Lesson's headings: On this page from 1280 px and the phone's chapter bar, in a `columns` layout. */
   contents?: readonly ContentsEntry[];
   /** What the page is, for the position column's "This …" line — a Problem says "This Problem" (integrator 8126617936 point 10). */
   contentsNoun?: string;
   /** A Problem's reading-depth plan (RD-1 §1–3): the control at the left end of the bar, before Reading and Focus. */
   depth?: DepthPlan;
   /** The device's remembered Study/Read and text size, read on the server (FE-3 §7.3.1). */
   prefs?: ReaderPrefs;
   /** Present when the build offers preparation: the sidebar then marks the entries a signed-in learner completed. */
   itemState?: StoryApiProps;
   children: ReactNode;
}

/** The section being read and where it sits, so entering or leaving Focus keeps it in place. */
function sectionAnchor(): { element: Element; top: number } | null {
   let anchor: { element: Element; top: number } | null = null;
   for (const element of document.querySelectorAll("[data-reader] [data-catalog-body] :is(h2, h3)[id]")) {
      const top = element.getBoundingClientRect().top;
      if (top > READING_LINE) break;
      anchor = { element, top };
   }
   return anchor;
}

/**
 * Focus (FE-3 §7.3.1): a temporary view, never stored, from 768 px. It ends with the page; Escape leaves it unless something
 * open, or a text field, has a use for the key first. It changes neither Study/Read nor the text size.
 */
function useFocusView() {
   const [on, setOn] = useState(false);
   const wide = useMediaQuery(TABLET) !== false;
   const active = on && wide;
   const anchor = useRef<ReturnType<typeof sectionAnchor>>(null);
   function toggle() {
      anchor.current = sectionAnchor();
      setOn((value) => !value);
   }
   // The Track bar is outside the shell, so the page's root carries the state.
   useLayoutEffect(() => {
      document.documentElement.toggleAttribute("data-reader-focus", active);
      const held = anchor.current;
      anchor.current = null;
      if (held) window.scrollBy?.({ top: held.element.getBoundingClientRect().top - held.top, behavior: "instant" });
      return () => document.documentElement.removeAttribute("data-reader-focus");
   }, [active]);
   useEffect(() => {
      if (!active) return;
      const onKey = (event: KeyboardEvent) => {
         if (event.key !== "Escape" || event.defaultPrevented) return;
         if (event.target instanceof Element && event.target.closest("input, textarea, select, [contenteditable]")) return;
         if (document.querySelector('[role="dialog"], [role="menu"]')) return;
         toggle();
      };
      window.addEventListener("keydown", onKey);
      return () => window.removeEventListener("keydown", onKey);
   }, [active]);
   return { active, toggle };
}

/** Below 1280 px the page's study tools open in a side sheet; the page behind is inert while it is open. */
function ToolsSheet({ tools }: { tools: ReactNode }) {
   const [open, setOpen] = useState(false);
   const release = useRef<() => void>(undefined);
   // A tool that moves the reader (Go to source) closes the sheet first and acts once focus would return (P8-T27).
   const after = useRef<() => void>(undefined);
   const closeThen = (next: () => void) => {
      after.current = next;
      change(false);
   };
   function change(next: boolean) {
      release.current?.();
      release.current = next ? inertPage() : undefined;
      setOpen(next);
   }
   useEffect(() => () => release.current?.(), []);
   return (
      <Sheet open={open} onOpenChange={change}>
         <SheetTrigger asChild>
            <button type="button" className={cn(BAR_BUTTON, "max-md:min-w-11 max-md:justify-center max-md:px-2")}>
               <NotebookPen aria-hidden="true" className="size-4" />
               <span className="max-md:sr-only">Study tools</span>
            </button>
         </SheetTrigger>
         <SheetContent
            side="right"
            className="gap-0 motion-reduce:animate-none"
            onCloseAutoFocus={(event) => {
               const next = after.current;
               if (!next) return;
               after.current = undefined;
               event.preventDefault();
               next();
            }}
         >
            <SheetHeader className="min-h-16 justify-center border-b px-6 py-3 pr-16">
               <SheetTitle className="text-body">Study tools</SheetTitle>
               <SheetDescription className="sr-only">Tools for the page you are reading</SheetDescription>
            </SheetHeader>
            <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4">
               <ToolsSheetProvider value={closeThen}>{tools}</ToolsSheetProvider>
            </div>
         </SheetContent>
      </Sheet>
   );
}

/**
 * The shared reader shell (P8-T26): a 76 px rail that expands to a 272 px Track sidebar from 768 px, a top bar with the
 * Study/Read control on every readable page, the page, a contextual column from 1280 px, and the site footer. The page keeps
 * its own `<main>`; the global header stays the only site navigation. Track orientation comes only from `outline`, and a
 * locked page has neither it nor the reading controls.
 */
export function ReaderShell({ itemState, ...props }: ReaderShellProps) {
   const current = props.access === "readable" ? props.outline?.groups.flatMap(({ entries }) => entries).find((entry) => entry.current)?.id : undefined;
   const shell = <Shell {...props} />;
   return itemState && props.access === "readable" ? (
      <CompletionMarksProvider {...itemState} skip={current ?? null}>
         {shell}
      </CompletionMarksProvider>
   ) : (
      shell
   );
}

function Shell({ access, surface, outline, tools, modeControl = true, columns = false, contents, contentsNoun, depth, prefs: served = DEFAULT_READER_PREFS, children }: Omit<ReaderShellProps, "itemState">) {
   const orientation = readerOrientation(outline);
   const track = orientation.outline;
   const [prefs, setPrefs] = useState(() => initialReaderPrefs(served));
   const { mode, chosenSize } = prefs;
   // Read mode is the tab bar's first exception: the focused page carries no site navigation.
   useEffect(() => (mode === "read" ? suppressTabBar("read-mode") : undefined), [mode]);
   // null follows the responsive default, never the page type (N2); an explicit choice is stored in the
   // device prefs cookie, which the server reads, so a stored fold is already right at first paint.
   // A reload in Read starts folded even with a stored "open", exactly as choosing Read folds it in session;
   // the stored fold is for Study, where the return restores it.
   const [chosen, setChosenState] = useState<boolean | null>(() =>
      mode === "read" ? false : prefs.sidebar === null ? null : prefs.sidebar === "open"
   );
   function setChosen(next: boolean | null, { store = false }: { store?: boolean } = {}) {
      setChosenState(next);
      if (!store) return;
      // A statically rendered surface never knows the stored mode or size — its server render reads no cookie, so its
      // state holds defaults — and writing the fold with those would erase the reader's choices. Where mode and size
      // are controlled the cookie is already in step with the state, so the live cookie's values win either way.
      const live = readLiveReaderPrefs();
      remember({ mode: live ? live.mode : mode, chosenSize: live ? live.chosenSize : chosenSize, sidebar: next === null ? null : next ? "open" : "closed" });
   }
   // Statically rendered pages cannot know the stored fold on the server; the root layout's pre-paint script records
   // it on <html> and the stylesheet already paints it. Adopt the same value once mounted, into the preference as
   // well as the moment's state, so a later mode or size change never writes a null fold over the stored one. The
   // cookie itself already holds the value — nothing here writes it again.
   useLayoutEffect(() => {
      if (prefs.sidebar !== null) return;
      const override = document.documentElement.dataset.readerSidebarOverride;
      if (override !== "open" && override !== "closed") return;
      // The first client render must match the server HTML, so the stored fold can only enter state here, once mounted —
      // the stylesheet has already painted it, so nothing moves. This adoption is exactly what the effect is for.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setChosenState(override === "open");
      setPrefs((current) => (current.sidebar === null ? { ...current, sidebar: override } : current));
      // Once, at mount: the adoption of the pre-paint record. Later writes update the record themselves.
      // eslint-disable-next-line react-hooks/exhaustive-deps
   }, []);
   // The header's place for a page control, from 768 px.
   const [headerSlot, setHeaderSlot] = useState<HTMLElement | null>(null);
   const focus = useFocusView();
   // One responsive default for every reader page (N2): the rail opens where it has room, never by page type —
   // a layout-dependent breakpoint re-created exactly the per-type difference the fold unification removed.
   const wide = useMediaQuery(MARGIN) === true;
   const margin = useMediaQuery(MARGIN);
   const tablet = useMediaQuery(TABLET);
   const study = mode === "study";
   const expanded = !focus.active && (chosen ?? (study && wide));
   const readable = access === "readable";
   const hasTools = readable && study && tools != null;
   const headings = readable && columns && contents && contents.length > 0 ? contents : null;
   const toolsColumn = hasTools && !focus.active;
   const onThisPage = headings && !focus.active ? <OnThisPage entries={headings} noun={contentsNoun} /> : null;

   function remember(next: ReaderPrefs) {
      setPrefs(next);
      writeReaderPrefs(next);
   }
   function changeMode(next: ReaderMode) {
      if (next === mode) return;
      // Every preference write merges the live cookie for the fields it does not control: a statically rendered
      // surface never knows the stored values, and no control may write a value it did not change.
      const live = readLiveReaderPrefs();
      remember({ mode: next, chosenSize: live ? live.chosenSize : chosenSize, sidebar: live ? live.sidebar : prefs.sidebar });
      // Read folds the sidebar; Study returns it to the stored fold, using the responsive default only when
      // nothing is stored. The move itself is never written over the stored fold.
      setChosenState(next === "read" ? false : prefs.sidebar === null ? null : prefs.sidebar === "open");
   }
   function changeSize(next: ReadSize) {
      const live = readLiveReaderPrefs();
      remember({ mode: live ? live.mode : mode, chosenSize: next, sidebar: live ? live.sidebar : prefs.sidebar });
   }

   // No Track means no sidebar and nothing to fold: the state is closed even in study with a stored open fold,
   // so no rule keyed on the open state can act on a page the fold never visually concerned.
   const sidebarState = !track || focus.active ? "closed" : chosen === null ? (study ? "auto" : "closed") : chosen ? "open" : "closed";

   // The sidebar's Problem rows share the one batched practice read for the whole outline (N3); with no Problem row
   // in it there is nothing to offer and nothing is read.
   const withPractice = track?.groups.some((group) => group.entries.some((entry) => entry.type === "problem")) === true;
   const tree = (
      <ReaderModeProvider mode={mode} chosenSize={chosenSize} headerSlot={headerSlot}>
         <div
            data-reader
            data-reader-surface={surface}
            data-reader-mode={mode}
            data-reader-sidebar-state={sidebarState}
            data-reader-layout={columns ? "columns" : undefined}
            data-reader-toc={headings ? "" : undefined}
            data-track={columns && track?.href ? trackIdentityOfHref(track.href)?.family : undefined}
            className={cn(
               "reader-shell min-h-[calc(100vh-4rem)]",
               columns ? "lg:grid" : "md:grid",
               track && (columns ? "lg:grid-cols-[var(--reader-rail-width)_minmax(0,1fr)]" : "md:grid-cols-[var(--reader-rail-width)_minmax(0,1fr)]")
            )}
         >
            {track ? (
               <aside
                  aria-label="Track navigation"
                  className={cn("reader-rail sticky top-16 hidden h-[calc(100vh-4rem)] flex-col overflow-y-auto border-r border-border", columns ? "lg:flex" : "md:flex")}
               >
                  <div className="flex flex-col items-center gap-1 py-3 data-[expanded=true]:items-start data-[expanded=true]:px-4" data-expanded={expanded}>
                     {focus.active ? null : (
                        <button
                           type="button"
                           aria-expanded={expanded}
                           aria-controls={SIDEBAR_ID}
                           onClick={() => setChosen(!expanded, { store: true })}
                           className="flex size-11 cursor-pointer items-center justify-center rounded-md text-foreground transition-micro hover:bg-muted"
                        >
                           {expanded ? <PanelLeftClose aria-hidden="true" className="size-5" /> : <PanelLeftOpen aria-hidden="true" className="size-5" />}
                           <span className="sr-only">{expanded ? "Collapse Track sidebar" : "Expand Track sidebar"}</span>
                        </button>
                     )}
                     {track.href ? (
                        <PendingLink
                           href={track.href}
                           data-reader-rail-icon
                           className="flex size-11 items-center justify-center rounded-md text-muted-foreground transition-micro hover:bg-muted hover:text-foreground"
                        >
                           <ListTree aria-hidden="true" className="size-5" />
                           <span className="sr-only">Track overview: {track.title}</span>
                        </PendingLink>
                     ) : null}
                  </div>
                  <div id={SIDEBAR_ID} data-reader-sidebar className="reader-sidebar px-4 pb-6">
                     <TrackSidebar outline={track} />
                  </div>
               </aside>
            ) : null}
            <div className="min-w-0">
               {(modeControl && readable) || track ? (
                  // Without the reading control the bar holds only the drawer button, so it goes where the rail appears.
                  // A locked page with orientation gets the same bar: the drawer is how its Track contents open on narrow
                  // widths (S-LSN-18 revised) — the reading controls themselves stay readable-only.
                  <div className={cn("reader-topbar sticky top-16 z-40 flex min-h-14 items-center gap-2 border-b border-border px-4 md:px-6", !(modeControl && readable) && (columns ? "lg:hidden" : "md:hidden"))}>
                     {track ? <TrackDrawer outline={track} below={columns ? "lg" : "md"} /> : null}
                     {headings ? <ChapterBar entries={headings} className="md:hidden" /> : null}
                     {depth && readable ? <DepthControl plan={depth} /> : null}
                     <div className="ml-auto flex shrink-0 items-center gap-1 md:gap-2">
                        {hasTools && margin === false ? <ToolsSheet tools={tools} /> : null}
                        {modeControl && readable ? (
                           <>
                              <ReadingMenu mode={mode} onModeChange={changeMode} chosenSize={chosenSize} onSizeChange={surface === "paper" ? changeSize : undefined} />
                              <button type="button" aria-pressed={focus.active} onClick={focus.toggle} className={cn(BAR_BUTTON, "max-md:hidden aria-pressed:bg-muted")}>
                                 <Maximize aria-hidden="true" className="size-4" />
                                 Focus
                              </button>
                              {tablet === true ? <div ref={setHeaderSlot} data-reader-header-slot className="empty:hidden" /> : null}
                           </>
                        ) : null}
                     </div>
                  </div>
               ) : null}
               <div
                  className={cn(
                     !focus.active && (hasTools || headings) && "xl:grid xl:gap-8 xl:pr-8",
                     !focus.active && (hasTools ? "xl:grid-cols-[minmax(0,1fr)_17rem]" : headings && "xl:grid-cols-[minmax(0,1fr)_12.5rem]")
                  )}
               >
                  {/* The flow diagram's frame measures this cell (100cqi): exactly the area right of the
                      Track sidebar — and clear of the practice rail at xl while the card sits beside the
                      reading flow — in pure CSS, correct in the first paint. */}
                  <div className="min-w-0" style={{ containerType: "inline-size" }}>{children}</div>
                  {onThisPage ? (
                     <div className="hidden self-start py-12 xl:sticky xl:top-32 xl:block xl:max-h-[calc(100vh-8rem)] xl:overflow-y-auto">
                        {onThisPage}
                        {toolsColumn && margin === true ? <aside aria-label="Study tools">{tools}</aside> : null}
                     </div>
                  ) : toolsColumn && margin === true ? (
                     <aside aria-label="Study tools" className="self-start py-12 xl:sticky xl:top-32">
                        {tools}
                     </aside>
                  ) : null}
               </div>
               <Footer />
            </div>
         </div>
      </ReaderModeProvider>
   );
   return withPractice ? (
      <PracticeCardsProvider apiUrl={prepApiUrl()}>{tree}</PracticeCardsProvider>
   ) : (
      tree
   );
}
