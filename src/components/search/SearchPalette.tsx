"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { BookOpen, FileText, ListTree, PenLine, Search } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useId, useState, type KeyboardEvent, type MouseEvent } from "react";
import { PremiumMark } from "@/components/catalog/EntryRow";
import { itemStateAvailable } from "@/components/prepare/reader/itemStateAvailable";
import { useStoryClient } from "@/components/prepare/stories/useStoryClient";
import { Button } from "@/components/ui/button";
import { homePlacement } from "@/lib/catalog/curriculum";
import { trackIdentity } from "@/lib/catalog/trackFamily";
import { mayLeave } from "@/lib/leave-guard";
import { useSessionGeneration } from "@/hooks/use-session-owner";
import { prepApiUrl, prepEnabled } from "@/lib/prep-flag";
import { loadSearchIndex } from "@/lib/search/indexClient";
import { highlight, searchRows } from "@/lib/search/match";
import type { SearchIndex, SearchRow } from "@/lib/search/searchIndex";

type Kind = "all" | SearchRow["type"];

const KINDS: { value: Kind; label: string }[] = [
   { value: "all", label: "All" },
   { value: "lesson", label: "Lessons" },
   { value: "knowledge", label: "Knowledge" },
   { value: "problem", label: "Problems" },
];
/** Result groups, in the approved board's order. */
const GROUPS: { type: SearchRow["type"]; label: string }[] = [
   { type: "knowledge", label: "Knowledge" },
   { type: "lesson", label: "Lessons" },
   { type: "problem", label: "Problems" },
];
const KIND_NAME = { knowledge: "Knowledge", lesson: "Lesson", problem: "Problem" } as const;
const ICON = { knowledge: BookOpen, lesson: FileText, problem: PenLine } as const;
const RECENT_LIMIT = 5;
const ANNOUNCE_AFTER_MS = 300;

interface Option {
   key: string;
   href: string;
   row: SearchRow | null;
   title: string;
   /** A Track of the starting list. */
   slug?: string;
}

interface Group {
   label: string;
   options: Option[];
}

/** The Track this page belongs to: a Track's own pages, or a Lesson or Problem's home Track. */
function contextTrack(pathname: string, index: SearchIndex): string | null {
   const track = /^\/tracks\/([a-z0-9-]+)/.exec(pathname);
   if (track) return index.tracks.some(({ slug }) => slug === track[1]) ? track[1] : null;
   const item = /^\/(lesson|problem)s\/([a-z0-9-]+)$/.exec(pathname);
   const row = item && index.items.find(({ content_id }) => content_id === `${item[1]}.${item[2]}`);
   return row ? (homePlacement(row.placements)?.track_slug ?? null) : null;
}

const NONE: string[] = [];

/** The signed-in learner's recently visited items; empty when signed out or item state is off. */
function useRecent(): string[] {
   const apiUrl = prepEnabled() ? prepApiUrl() : null;
   const client = useStoryClient({ apiUrl });
   // Kept with the session it was read for, so a sign-out in another tab takes the list down.
   const generation = useSessionGeneration();
   const [recent, setRecent] = useState<{ generation: number; ids: string[] }>({ generation: 0, ids: [] });
   useEffect(() => {
      if (!client || !apiUrl) return;
      let live = true;
      void itemStateAvailable(apiUrl, client)
         .then(async (on) => (on ? client.getRecent({ limit: RECENT_LIMIT }) : null))
         .then((result) => {
            if (live && result?.status === "ok") setRecent({ generation, ids: result.data.items.map(({ content_id }) => content_id) });
         })
         .catch((error) => console.error("search: could not read recent visits:", error));
      return () => {
         live = false;
      };
   }, [client, apiUrl, generation]);
   return recent.generation === generation ? recent.ids : NONE;
}

const rowOption = (row: SearchRow): Option => ({ key: row.content_id, href: row.href, row, title: row.title });

/** The path line of a result: its home placement, or its placement in this Track when the results are narrowed to it. */
function Placement({ row, index, track }: { row: SearchRow; index: SearchIndex; track: string | null }) {
   const placement = track ? row.placements.find((p) => p.track_slug === track) : homePlacement(row.placements);
   if (!placement) return <>{KIND_NAME[row.type]}</>;
   const number = (index.tracks.find((t) => t.slug === placement.track_slug)?.modules.findIndex((m) => m.key === placement.module_key) ?? -1) + 1;
   return (
      <span data-track={trackIdentity(placement.track_slug).family} className="inline-flex items-center gap-1.5">
         <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-[var(--track-mark)]" />
         {[placement.track_title, number > 0 ? `Module ${number}` : null, KIND_NAME[row.type]].filter(Boolean).join(" · ")}
      </span>
   );
}

function Palette({ close }: { close: () => void }) {
   const router = useRouter();
   const pathname = usePathname();
   const [load, setLoad] = useState<{ status: "loading" | "failed" } | { status: "ready"; index: SearchIndex }>({ status: "loading" });
   const [attempt, setAttempt] = useState(0);
   const [query, setQuery] = useState("");
   const [kind, setKind] = useState<Kind>("all");
   const [thisTrack, setThisTrack] = useState(false);
   const [chosen, setChosen] = useState<number | null>(null);
   const [announced, setAnnounced] = useState("");
   const recent = useRecent();
   const id = useId();

   useEffect(() => {
      let live = true;
      loadSearchIndex().then(
         (index) => live && setLoad({ status: "ready", index }),
         (error) => {
            console.error(error);
            if (live) setLoad({ status: "failed" });
         }
      );
      return () => {
         live = false;
      };
   }, [attempt]);

   const index = load.status === "ready" ? load.index : null;
   const context = index ? contextTrack(pathname, index) : null;
   const narrowed = thisTrack ? context : null;
   const searching = query.trim() !== "";

   const wanted = (row: SearchRow) =>
      (kind === "all" || row.type === kind) && (!narrowed || row.placements.some((p) => p.track_slug === narrowed));
   let groups: Group[] = [];
   if (index && searching) {
      const found = searchRows(index.items.filter(wanted), query);
      groups = GROUPS.map(({ type, label }) => ({ label, options: found.filter((row) => row.type === type).map(rowOption) }));
   } else if (index) {
      const visited = recent.flatMap((contentId) => index.items.find((row) => row.content_id === contentId) ?? []).filter(wanted);
      groups = visited.length
         ? [{ label: "Recently visited", options: visited.map(rowOption) }]
         : [{ label: "Tracks", options: index.tracks.map(({ slug, title }) => ({ key: slug, slug, href: `/tracks/${slug}`, row: null, title })) }];
   }
   groups = groups.filter(({ options }) => options.length > 0);
   const options = groups.flatMap((group) => group.options);
   // With a query the best result is ready for Enter; the starting list waits for an arrow key.
   const active = Math.min(chosen ?? (searching ? 0 : -1), options.length - 1);
   const optionId = (position: number) => `${id}option-${position}`;
   const count = searching && index ? options.length : null;

   useEffect(() => {
      const timer = setTimeout(() => setAnnounced(count === null ? "" : `${count} ${count === 1 ? "result" : "results"}`), ANNOUNCE_AFTER_MS);
      return () => clearTimeout(timer);
   }, [count, query]);

   useEffect(() => {
      if (active >= 0) document.getElementById(optionId(active))?.scrollIntoView?.({ block: "nearest" });
   });

   async function go(href: string) {
      close();
      if (await mayLeave()) router.push(href);
   }

   function onKeyDown(event: KeyboardEvent) {
      // An input method's own Enter and arrows choose characters, not results.
      if (event.nativeEvent.isComposing || options.length === 0) return;
      const move = { ArrowDown: (active + 1) % options.length, ArrowUp: active <= 0 ? options.length - 1 : active - 1, Home: 0, End: options.length - 1 }[event.key];
      if (move !== undefined) {
         event.preventDefault();
         setChosen(move);
      } else if (event.key === "Enter" && active >= 0) {
         event.preventDefault();
         const { href } = options[active];
         if (event.metaKey || event.ctrlKey) window.open(href, "_blank", "noopener,noreferrer");
         else void go(href);
      }
   }

   // A modified or middle click stays the browser's: a new tab, with the palette left as it is.
   function onClick(event: MouseEvent, href: string) {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      void go(href);
   }

   const change = <T,>(set: (value: T) => void) => (value: T) => {
      set(value);
      setChosen(null);
   };

   const chip = "inline-flex min-h-11 items-center rounded-full border border-border px-4 text-sm font-medium text-muted-foreground transition-micro hover:text-foreground aria-pressed:border-foreground aria-pressed:bg-secondary aria-pressed:text-foreground md:min-h-9 md:px-3";
   let position = 0;

   return (
      <>
         <div className="flex items-center gap-2 border-b border-border px-3">
            <Search aria-hidden="true" className="size-5 shrink-0 text-muted-foreground" />
            <input
               type="text"
               role="combobox"
               aria-label="Search the library"
               aria-expanded={options.length > 0}
               aria-controls={options.length > 0 ? `${id}list` : undefined}
               aria-activedescendant={active >= 0 ? optionId(active) : undefined}
               aria-autocomplete="list"
               autoComplete="off"
               spellCheck={false}
               enterKeyHint="search"
               placeholder="Search lessons, knowledge and problems"
               value={query}
               onChange={(event) => change(setQuery)(event.target.value)}
               onKeyDown={onKeyDown}
               className="h-14 min-w-0 flex-1 bg-transparent text-body text-foreground outline-none placeholder:text-muted-foreground"
            />
            <Dialog.Close asChild>
               <Button type="button" variant="ghost" className="h-11 px-3 text-sm">
                  Close
               </Button>
            </Dialog.Close>
         </div>
         <div role="group" aria-label="Filter results" className="flex flex-wrap gap-2 px-3 py-2">
            {KINDS.map(({ value, label }) => (
               <button key={value} type="button" aria-pressed={kind === value} onClick={() => change(setKind)(value)} className={chip}>
                  {label}
               </button>
            ))}
            {context ? (
               <button type="button" aria-pressed={thisTrack} onClick={() => change(setThisTrack)(!thisTrack)} className={chip}>
                  This Track only
               </button>
            ) : null}
         </div>
         <p role="status" className="sr-only">
            {announced}
         </p>
         {/* Focusable so the keyboard can scroll it; the options themselves are reached from the input. */}
         <div tabIndex={0} role="group" aria-label="Results" className="min-h-0 flex-1 overflow-y-auto overscroll-contain border-t border-border p-2 -outline-offset-2">
            {load.status === "loading" ? <p className="m-0 p-3 text-supporting text-muted-foreground">Loading the library…</p> : null}
            {load.status === "failed" ? (
               <div role="alert" className="space-y-3 p-3">
                  <p className="m-0 text-body text-foreground">Search isn&apos;t available right now.</p>
                  <Button
                     type="button"
                     variant="outline"
                     onClick={() => {
                        setLoad({ status: "loading" });
                        setAttempt((n) => n + 1);
                     }}
                  >
                     Try again
                  </Button>
               </div>
            ) : null}
            {index && searching && options.length === 0 ? (
               <p className="m-0 p-3 text-supporting text-muted-foreground">
                  No matches for &quot;{query.trim()}&quot;. Try a Track name or topic.{" "}
                  <Link href="/knowledge" prefetch={false} onClick={close} className="font-medium text-[var(--primary-text)] underline underline-offset-4">
                     Browse Knowledge
                  </Link>
               </p>
            ) : null}
            {index && options.length > 0 ? (
               <div role="listbox" id={`${id}list`} aria-label="Results">
                  {groups.map((group, g) => (
                     <div key={group.label} role="group" aria-labelledby={`${id}group-${g}`}>
                        <div id={`${id}group-${g}`} role="presentation" className="px-3 pt-3 pb-1 text-xs font-semibold tracking-[0.08em] text-muted-foreground uppercase">
                           {group.label}
                        </div>
                        {group.options.map((option) => {
                           const at = position++;
                           const Icon = option.row ? ICON[option.row.type] : ListTree;
                           return (
                              <a
                                 key={option.key}
                                 id={optionId(at)}
                                 role="option"
                                 aria-selected={at === active}
                                 tabIndex={-1}
                                 href={option.href}
                                 onClick={(event) => onClick(event, option.href)}
                                 onMouseMove={() => at !== active && setChosen(at)}
                                 className="flex min-h-12 items-start gap-3 rounded-md px-3 py-2.5 aria-selected:bg-secondary"
                              >
                                 <Icon aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                                 <span className="min-w-0 flex-1">
                                    <span className="block text-body font-medium text-foreground wrap-anywhere">
                                       {searching
                                          ? highlight(option.title, query).map((piece, i) =>
                                               piece.match ? (
                                                  <mark key={i} className="bg-transparent font-bold text-foreground underline decoration-2 underline-offset-4">
                                                     {piece.text}
                                                  </mark>
                                               ) : (
                                                  piece.text
                                               )
                                            )
                                          : option.title}
                                    </span>
                                    <span className="block text-supporting text-muted-foreground">
                                       {option.row ? (
                                          <Placement row={option.row} index={index} track={narrowed} />
                                       ) : (
                                          <span data-track={trackIdentity(option.slug!).family} className="inline-flex items-center gap-1.5">
                                             <span aria-hidden="true" className="size-2 rounded-full bg-[var(--track-mark)]" />
                                             Track
                                          </span>
                                       )}
                                    </span>
                                 </span>
                                 {option.row?.access === "premium" ? <PremiumMark /> : null}
                              </a>
                           );
                        })}
                     </div>
                  ))}
               </div>
            ) : null}
         </div>
      </>
   );
}

interface SearchPaletteProps {
   open: boolean;
   onOpenChange: (open: boolean) => void;
   returnFocus: () => void;
}

/** The search dialog (FE-3 §8.1): full screen below 768 px, centred from there. Its opener makes the page inert. */
export default function SearchPalette({ open, onOpenChange, returnFocus }: SearchPaletteProps) {
   return (
      <Dialog.Root open={open} onOpenChange={onOpenChange}>
         <Dialog.Portal>
            <Dialog.Overlay className="fixed inset-0 z-[60] bg-black/50" />
            <Dialog.Content
               aria-describedby={undefined}
               data-search-palette
               onCloseAutoFocus={(event) => {
                  event.preventDefault();
                  returnFocus();
               }}
               className="fixed inset-0 z-[60] flex flex-col bg-background outline-none md:inset-x-0 md:top-[12vh] md:bottom-auto md:mx-auto md:max-h-[76vh] md:w-[40rem] md:rounded-xl md:border md:border-border md:shadow-lg"
            >
               <Dialog.Title className="sr-only">Search the library</Dialog.Title>
               <Palette close={() => onOpenChange(false)} />
            </Dialog.Content>
         </Dialog.Portal>
      </Dialog.Root>
   );
}
