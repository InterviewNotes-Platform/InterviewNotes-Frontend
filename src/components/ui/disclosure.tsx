"use client";

import { useId, useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

interface DisclosureProps {
   title: ReactNode;
   /** Quiet text beside the title, such as a count; part of the control's accessible name. */
   detail?: ReactNode;
   defaultOpen?: boolean;
   /** Controlled state, for a caller that must close the panel itself; leave out and the control keeps its own. */
   open?: boolean;
   onOpenChange?: (open: boolean) => void;
   /** A quieter title, for a control inside a reading flow rather than a section of its own. */
   compact?: boolean;
   /** The heading level of the control, so it fits the page's outline. */
   level?: "h2" | "h3";
   /** Opens and closes with no transition, for a panel opened by arrival rather than by the reader. */
   instant?: boolean;
   className?: string;
   children: ReactNode;
}

/**
 * A heading whose native button shows or hides its panel, so Enter and Space work unaided. A collapsed
 * panel is `inert`: not focusable and not read out. The height change itself is instant (the site-wide
 * motion rules); the content fades and rises 4 px instead, and only after the first toggle, so a panel
 * server-rendered open never animates the first paint.
 */
export function Disclosure({
   title,
   detail,
   defaultOpen = false,
   open: controlled,
   onOpenChange,
   compact = false,
   level: Heading = "h2",
   instant = false,
   className,
   children,
}: DisclosureProps) {
   const [own, setOwn] = useState(defaultOpen);
   const open = controlled ?? own;
   const panelId = `${useId()}-panel`;
   // The open animation plays only after the state first changes, so a panel server-rendered open never
   // animates the first paint (the site-wide motion rules); the attribute appears with the first toggle.
   const [wasOpen, setWasOpen] = useState(open);
   const [toggled, setToggled] = useState(false);
   if (open !== wasOpen) {
      setWasOpen(open);
      if (!toggled) setToggled(true);
   }
   const toggle = () => {
      setOwn(!open);
      onOpenChange?.(!open);
   };

   return (
      <div data-slot="disclosure" data-state={open ? "open" : "closed"} {...(toggled && !instant ? { "data-toggled": "" } : {})} className={className}>
         <Heading className="-mx-2 my-0">
            <button
               type="button"
               aria-expanded={open}
               aria-controls={panelId}
               onClick={toggle}
               className="flex min-h-11 w-full items-center gap-4 rounded-md px-2 py-3 text-left transition-micro -outline-offset-2 hover:text-[var(--primary-text)]"
            >
               <span className={cn("min-w-0 flex-1 text-balance", compact ? "text-body font-semibold" : "text-subsection")}>{title}</span>
               {detail ? (
                  <>
                     {" "}
                     <span className="shrink-0 text-supporting font-normal text-muted-foreground">{detail}</span>
                  </>
               ) : null}
               <ChevronDown
                  aria-hidden="true"
                  className={cn("size-5 shrink-0 text-muted-foreground transition-transform duration-200 ease-standard", open && "rotate-180")}
               />
            </button>
         </Heading>
         <div
            id={panelId}
            inert={!open}
            className={cn("grid", open ? "visible grid-rows-[1fr]" : "invisible grid-rows-[0fr]")}
         >
            <div data-disclosure-body="" className="-mx-2 min-h-0 overflow-hidden px-2">{children}</div>
         </div>
      </div>
   );
}
