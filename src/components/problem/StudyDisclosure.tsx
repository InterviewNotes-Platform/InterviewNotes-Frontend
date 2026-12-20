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
export function StudyDisclosure({ id, title, before, level = 3, children }: { id: string; title: ReactNode; before?: ReactNode; level?: 3 | 4; children: ReactNode }) {
   const details = useRef<HTMLDetailsElement>(null);

   useEffect(() => {
      const follow = () => {
         const targetId = fragment();
         const target = targetId ? document.getElementById(targetId) : null;
         if (!targetId || !target || !details.current || (targetId !== id && !details.current.contains(target))) return;
         details.current.open = true;
         for (let parent = details.current.parentElement?.closest("details"); parent; parent = parent.parentElement?.closest("details") ?? null) parent.open = true;
         window.requestAnimationFrame(() => {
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
               {level === 4 ? (
                  <h4 className="m-0 inline text-body font-semibold text-balance">{title}</h4>
               ) : (
                  <h3 className="m-0 inline text-body font-semibold text-balance">{title}</h3>
               )}
               <span className="absolute top-1/2 right-2 -translate-y-1/2">
                  <ChevronDown aria-hidden="true" className="size-5 text-muted-foreground transition-transform duration-200 ease-standard group-open:rotate-180 motion-reduce:transition-none" />
               </span>
            </summary>
            <div className="pb-5">{children}</div>
         </details>
      </div>
   );
}
