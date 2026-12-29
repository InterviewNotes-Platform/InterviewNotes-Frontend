"use client";

import { useState, useSyncExternalStore, type ReactNode } from "react";
import { Disclosure } from "@/components/ui/disclosure";

interface ModulePartProps {
   /** Names the section and the tab-session key that remembers whether it is open. */
   label: string;
   memoryKey: string;
   detail: ReactNode;
   defaultOpen?: boolean;
   children: ReactNode;
}

// Session storage may be refused (privacy modes): the section then just keeps its default.
function remembered(key: string): string | null {
   try {
      return window.sessionStorage.getItem(key);
   } catch {
      return null;
   }
}

const unchanging = () => () => {};

/** A Module page section (FE-3 §6.4). Whether it is open is remembered for this tab session only. */
export function ModulePart({ label, memoryKey, detail, defaultOpen = false, children }: ModulePartProps) {
   const key = `in:module-part:${memoryKey}`;
   const saved = useSyncExternalStore(unchanging, () => remembered(key), () => null);
   const [chosen, setChosen] = useState<boolean | null>(null);
   const open = chosen ?? (saved === null ? defaultOpen : saved === "open");

   const change = (next: boolean) => {
      setChosen(next);
      try {
         window.sessionStorage.setItem(key, next ? "open" : "closed");
      } catch {}
   };

   return (
      <section aria-label={label} className="rounded-xl border border-border bg-[var(--reader-paper)] px-4">
         {/* A remembered state is restored with no transition. */}
         <Disclosure title={<span className="text-body font-semibold">{label}</span>} detail={detail} open={open} onOpenChange={change} instant={chosen === null && saved !== null}>
            {children}
         </Disclosure>
      </section>
   );
}
