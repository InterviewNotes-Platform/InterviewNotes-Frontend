"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { ALargeSmall } from "lucide-react";
import { READ_SIZES, type ReadSize } from "@/lib/reader/readerPrefs";
import type { ReaderMode } from "@/lib/reader/shellPolicy";
import { useMediaQuery } from "./readerState";

const NAMES: Record<ReadSize, string> = { 17.5: "Smaller text", 19.5: "Standard text", 21.5: "Larger text" };
const STEPS: Record<string, number> = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 };
const RADIO =
   "min-h-11 min-w-11 flex-1 cursor-pointer rounded-[5px] px-3 font-medium text-muted-foreground transition-micro aria-checked:bg-[var(--primary-text)] aria-checked:text-[var(--reader-on-brand)] md:min-h-9";

/** The block at the top of the reading area, and where it is, so a size change can keep it in place. */
function readingAnchor(): { element: Element; top: number } | null {
   const blocks = document.querySelectorAll("[data-lesson-reader] [data-catalog-body] :is(p, li, h2, h3, [data-exhibit])");
   for (const element of blocks) {
      const top = element.getBoundingClientRect().top;
      if (top >= 180) return { element, top };
   }
   return null;
}

/** A radio group whose arrows move and select, like native radios. */
function Radios<T extends string | number>({ label, value, options, onChange }: {
   label: string;
   value: T;
   options: { value: T; name: string; text: string; size?: number }[];
   onChange: (value: T) => void;
}) {
   function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
      const step = STEPS[event.key];
      if (!step) return;
      event.preventDefault();
      const index = (options.findIndex((option) => option.value === value) + step + options.length) % options.length;
      onChange(options[index].value);
      (event.currentTarget.children[index] as HTMLElement | undefined)?.focus({ preventScroll: true });
   }
   return (
      <div role="radiogroup" aria-label={label} onKeyDown={onKeyDown} className="flex rounded-md border border-border p-0.5">
         {options.map((option) => (
            <button
               key={option.value}
               type="button"
               role="radio"
               aria-checked={value === option.value}
               aria-label={option.name === option.text ? undefined : option.name}
               tabIndex={value === option.value ? 0 : -1}
               onClick={() => onChange(option.value)}
               style={option.size ? { fontSize: `${option.size}px`, fontFamily: "var(--font-reader-serif, Georgia, serif)" } : undefined}
               className={`${RADIO} ${option.size ? "" : "text-supporting"}`}
            >
               {option.text}
            </button>
         ))}
      </div>
   );
}

/** Read's text size: the reading position stays where it is when the size changes. */
function SizeRadios({ chosenSize, onChange }: { chosenSize: ReadSize | null; onChange: (size: ReadSize) => void }) {
   const phone = useMediaQuery("(min-width: 768px)") === false;
   function choose(next: ReadSize) {
      const anchor = readingAnchor();
      onChange(next);
      if (anchor) window.requestAnimationFrame(() => window.scrollBy({ top: anchor.element.getBoundingClientRect().top - anchor.top, behavior: "instant" }));
   }
   return (
      <Radios
         label="Text size"
         value={chosenSize ?? (phone ? 17.5 : 19.5)}
         options={READ_SIZES.map((value) => ({ value, name: NAMES[value], text: "A", size: value - 3 }))}
         onChange={choose}
      />
   );
}

const MODES = [
   { value: "study" as const, name: "Study", text: "Study" },
   { value: "read" as const, name: "Read", text: "Read" },
];

/** The reader header's reading preferences (FE-3 §7.3): Study or Read and, in Read on a page with prose, the text size. */
export function ReadingMenu({ mode, onModeChange, chosenSize, onSizeChange }: {
   mode: ReaderMode;
   onModeChange: (mode: ReaderMode) => void;
   chosenSize: ReadSize | null;
   /** Absent on a page with no text size, such as a Problem. */
   onSizeChange?: (size: ReadSize) => void;
}) {
   const [open, setOpen] = useState(false);
   const root = useRef<HTMLDivElement>(null);
   const trigger = useRef<HTMLButtonElement>(null);
   const panelId = useId();

   useEffect(() => {
      if (!open) return;
      const outside = (event: PointerEvent) => {
         if (!root.current?.contains(event.target as Node)) setOpen(false);
      };
      document.addEventListener("pointerdown", outside);
      return () => document.removeEventListener("pointerdown", outside);
   }, [open]);

   return (
      <div
         ref={root}
         className="relative"
         onKeyDown={(event) => {
            if (event.key !== "Escape" || !open) return;
            event.preventDefault();
            setOpen(false);
            trigger.current?.focus();
         }}
         onBlur={(event) => {
            if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpen(false);
         }}
      >
         <button
            ref={trigger}
            type="button"
            aria-label="Reading preferences"
            aria-expanded={open}
            aria-controls={open ? panelId : undefined}
            onClick={() => setOpen(!open)}
            className="inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center gap-2 rounded-md px-2 text-supporting font-medium text-foreground transition-micro hover:bg-muted md:min-h-9 md:px-3"
         >
            <ALargeSmall aria-hidden="true" className="size-5" />
            <span className="hidden md:inline">Reading</span>
         </button>
         {open ? (
            <div id={panelId} role="group" aria-label="Reading preferences" className="absolute right-0 top-full z-50 mt-1 w-56 space-y-3 rounded-lg border border-border bg-popover p-3 text-popover-foreground shadow-lg">
               <Radios label="Reading mode" value={mode} options={MODES} onChange={onModeChange} />
               {mode === "read" && onSizeChange ? <SizeRadios chosenSize={chosenSize} onChange={onSizeChange} /> : null}
            </div>
         ) : null}
      </div>
   );
}
