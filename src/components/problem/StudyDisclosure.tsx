"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";

function fragment(): string | null {
   if (!window.location.hash.startsWith("#")) return null;
   try {
      return decodeURIComponent(window.location.hash.slice(1));
   } catch {
      return null;
   }
}

/**
 * A native collapsed study section that also honours a direct link to its released section id. The disclosure works
 * without JavaScript; the effect only opens it for an arriving fragment and scrolls instantly. No position is stored.
 */
export function StudyDisclosure({ id, title, before, children }: { id: string; title: ReactNode; before?: ReactNode; children: ReactNode }) {
   const details = useRef<HTMLDetailsElement>(null);

   useEffect(() => {
      const follow = () => {
         if (fragment() !== id || !details.current) return;
         details.current.open = true;
         window.requestAnimationFrame(() => {
            const target = document.getElementById(id);
            if (!target) return;
            target.focus({ preventScroll: true });
            target.scrollIntoView({ block: "start", behavior: "instant" });
         });
      };
      const pending = new Set<number>();
      const later = () => {
         const timer = window.setTimeout(() => {
            pending.delete(timer);
            follow();
         }, 0);
         pending.add(timer);
      };
      later();
      const navigation = (window as { navigation?: EventTarget }).navigation;
      const [source, event] = navigation ? [navigation, "currententrychange"] : [window, "hashchange"];
      source.addEventListener(event, later);
      return () => {
         for (const timer of pending) window.clearTimeout(timer);
         source.removeEventListener(event, later);
      };
   }, [id]);

   return (
      <div id={id} tabIndex={-1} className="scroll-mt-48 outline-none">
         {before}
         <details ref={details} className="group">
            <summary className="relative -mx-2 block min-h-11 cursor-pointer list-none rounded-md px-2 py-3 pr-10 text-left transition-micro -outline-offset-2 hover:text-[var(--primary-text)] [&::-webkit-details-marker]:hidden">
               <h3 className="m-0 inline text-body font-semibold text-balance">{title}</h3>
               <span className="absolute top-1/2 right-2 -translate-y-1/2">
                  <ChevronDown aria-hidden="true" className="size-5 text-muted-foreground transition-transform duration-200 ease-standard group-open:rotate-180 motion-reduce:transition-none" />
               </span>
            </summary>
            <div className="pb-5">{children}</div>
         </details>
      </div>
   );
}
