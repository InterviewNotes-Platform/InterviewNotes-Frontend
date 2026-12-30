"use client";

import { ChevronDown } from "lucide-react";
import { useRef, useState } from "react";
import type React from "react";
import type { TopicPresentation } from "./presentation";

function TrailPath({ index, first, last, dotted }: { index: number; first: boolean; last: boolean; dotted: boolean }) {
   const x = index % 2 ? 46 : 30;
   const dash = dotted ? { strokeDasharray: "2 8", strokeWidth: 3 } : { strokeWidth: 2.5 };
   return (
      <span aria-hidden="true" className="pointer-events-none absolute top-0 bottom-0 left-0 w-[76px] text-[#a0714a] dark:text-[#b08865]">
         {!first ? (
            <svg viewBox="0 0 76 36" height="36" preserveAspectRatio="none" className="absolute top-0 left-0 w-[76px]" fill="none" stroke="currentColor" strokeLinecap="round">
               <path vectorEffect="non-scaling-stroke" d={`M38 0C38 14 ${x} 18 ${x} 36`} {...dash} />
            </svg>
         ) : null}
         {!last ? (
            <svg viewBox="0 0 76 100" preserveAspectRatio="none" className="absolute top-9 bottom-0 left-0 h-[calc(100%-36px)] w-[76px]" fill="none" stroke="currentColor" strokeLinecap="round">
               <path vectorEffect="non-scaling-stroke" d={`M${x} 0C${x} 45 38 55 38 100`} {...dash} />
            </svg>
         ) : null}
      </span>
   );
}

/** One stop on the winding trail. The line is presentation only; order and dates carry the meaning. */
export function TrailStop({
   index,
   count,
   topic,
   title,
   label,
   expanded,
   onToggle,
   children,
   dotted = false,
   iconOverride = null,
}: {
   index: number;
   count: number;
   topic: TopicPresentation;
   title: string;
   label: string;
   expanded: boolean;
   onToggle?: () => void;
   children?: React.ReactNode;
   dotted?: boolean;
   iconOverride?: React.ReactNode;
}) {
   const x = index % 2 ? 46 : 30;
   const toggleRef = useRef<HTMLButtonElement>(null);
   const [opened, setOpened] = useState(expanded);
   const Icon = topic.Icon;
   function collapse() {
      if (!expanded || !onToggle) return;
      toggleRef.current?.focus();
      onToggle();
   }
   const node = (
      <span
         style={{ ...topic.style, left: `calc(${x}px - 22px)` }}
         className={`absolute top-3.5 z-10 grid h-11 w-11 place-items-center rounded-full border-[1.5px] ${topic.node}`}
      >
         {iconOverride ?? <Icon size={25} strokeWidth={1.8} aria-hidden="true" />}
      </span>
   );
   return (
      <li className="relative grid min-h-[84px] grid-cols-[70px_1fr] sm:grid-cols-[76px_1fr]">
         <TrailPath index={index} first={index === 0} last={index === count - 1} dotted={dotted} />
         {node}
         <div className="col-start-2 min-w-0 py-3">
            {onToggle ? (
               <button
                  type="button"
                  aria-expanded={expanded}
                  onClick={() => {
                     if (!onToggle) return;
                     if (!expanded) setOpened(true);
                     onToggle();
                  }}
                  ref={toggleRef}
                  onKeyDown={(event) => {
                     if (event.key === "Escape" && expanded) {
                        event.stopPropagation();
                        collapse();
                     }
                  }}
                  className="flex min-h-12 w-full items-center justify-between gap-3 rounded-xl pr-1 text-left font-semibold text-foreground transition-micro hover:bg-primary/5"
               >
                  <span className="min-w-0">
                     <span className="block text-[15px] leading-6 text-pretty">{title}</span>
                     <span className="block text-supporting font-normal text-muted-foreground">{label}</span>
                  </span>
                  <ChevronDown size={18} aria-hidden="true" className={`shrink-0 text-muted-foreground transition-transform ${expanded ? "rotate-180" : ""}`} />
               </button>
            ) : (
               <div className="min-h-12 py-1 font-semibold text-foreground">
                  <span className="block text-[15px] leading-6">{title}</span>
                  <span className="block text-supporting font-normal text-muted-foreground">{label}</span>
               </div>
            )}
            {opened && children ? (
               <div
                  hidden={!expanded}
                  style={topic.style}
                  onKeyDown={(event) => {
                     if (event.key === "Escape") {
                        event.stopPropagation();
                        collapse();
                     }
                  }}
                  className={`mt-1.5 rounded-xl border border-border border-t-[3px] bg-card p-4 shadow-sm ${topic.panel}`}
               >
                  {children}
               </div>
            ) : null}
         </div>
      </li>
   );
}
