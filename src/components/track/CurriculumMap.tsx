"use client";

import { useRef, useState } from "react";
import { ArrowRight, Check, Circle, X } from "lucide-react";
import { PendingLink } from "@/components/navigation/PendingLink";
import { PremiumMark } from "@/components/catalog/EntryRow";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useCompletionMark } from "@/components/track/CompletionMarks";
import type { CatalogAccess } from "@/lib/catalog/types";
import { cn } from "@/lib/utils";

export interface CurriculumMapDesign {
   id: string;
   href: string;
   title: string;
   summary?: string;
   access: CatalogAccess;
}

export interface CurriculumMapSubdomain {
   key: string;
   title: string;
   designs: CurriculumMapDesign[];
}

function AccessMark({ access }: { access: CatalogAccess }) {
   return access === "premium" ? <PremiumMark /> : null;
}

function Status({ contentId }: { contentId: string }) {
   const state = useCompletionMark(contentId);
   if (!state) return null;
   const done = state === "complete";
   const Icon = done ? Check : Circle;
   return (
      <Badge variant="outline" className={done ? "border-[var(--track-mark)] bg-[var(--track-tint)] text-[var(--track-ink)]" : "text-muted-foreground"}>
         <Icon aria-hidden="true" />
         {done ? "Studied" : "Not started"}
      </Badge>
   );
}

function DesignTile({ design, selected, onSelect, rememberNode }: { design: CurriculumMapDesign; selected: boolean; onSelect: (id: string) => void; rememberNode: (id: string, node: HTMLButtonElement | null) => void }) {
   return (
      <button
         type="button"
         aria-pressed={selected}
         ref={(node) => {
            rememberNode(design.id, node);
         }}
         onClick={() => onSelect(design.id)}
         className={cn(
            "flex w-full flex-col items-start gap-2 rounded-xl border border-border bg-[var(--reader-paper)] p-3 text-left transition-micro -outline-offset-2 hover:border-[var(--track-mark)]",
            design.access === "premium" && "border-dashed",
            selected && "border-[var(--track-mark)] bg-[var(--track-tint)] ring-2 ring-[var(--track-mark)]/35"
         )}
      >
         <span className="flex min-w-0 flex-col gap-1.5">
            <span className="text-supporting font-semibold wrap-anywhere text-foreground">{design.title}</span>
            <span className="flex flex-wrap items-center gap-1.5">
               <AccessMark access={design.access} />
               <Status contentId={design.id} />
            </span>
         </span>
      </button>
   );
}

/** The optional design-first curriculum map. Tiles select in place; only the panel's explicit Open action navigates. */
export function CurriculumMap({ subdomains }: { subdomains: CurriculumMapSubdomain[] }) {
   const [selectedId, setSelectedId] = useState<string | null>(null);
   const tileNodes = useRef(new Map<string, HTMLButtonElement>());
   const rememberNode = (id: string, node: HTMLButtonElement | null) => {
      if (node) tileNodes.current.set(id, node);
      else tileNodes.current.delete(id);
   };
   const clearSelection = () => {
      const id = selectedId;
      setSelectedId(null);
      if (!id) return;
      // Clear removes its own button; return focus to the tile whose panel it closed.
      requestAnimationFrame(() => tileNodes.current.get(id)?.focus());
   };
   let selected: { design: CurriculumMapDesign; subdomain: CurriculumMapSubdomain } | null = null;
   for (const subdomain of subdomains) {
      const design = subdomain.designs.find(({ id }) => id === selectedId);
      if (design) {
         selected = { design, subdomain };
         break;
      }
   }

   return (
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_21rem] xl:items-start">
         <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
            {subdomains.map((subdomain, index) => (
               <section key={subdomain.key} aria-labelledby={`map_subdomain_${index + 1}`} className="rounded-2xl border border-border bg-background p-3 md:p-4">
                  <h2 id={`map_subdomain_${index + 1}`} className="m-0 text-body font-semibold wrap-anywhere font-[family-name:var(--font-reader-serif)]">
                     {subdomain.title}{" "}
                     <span className="ml-2 text-supporting font-normal text-muted-foreground">
                        {subdomain.designs.length} {subdomain.designs.length === 1 ? "design" : "designs"}
                     </span>
                  </h2>
                  {subdomain.designs.length ? (
                     <ul role="list" className="m-0 mt-3 grid list-none gap-2 p-0">
                        {subdomain.designs.map((design) => (
                           <li key={design.id}>
                              <DesignTile design={design} selected={design.id === selectedId} onSelect={(id) => setSelectedId((current) => (current === id ? null : id))} rememberNode={rememberNode} />
                           </li>
                        ))}
                     </ul>
                  ) : (
                     <p className="m-0 mt-3 text-supporting text-muted-foreground">No worked designs are published here yet.</p>
                  )}
               </section>
            ))}
         </div>
         <aside aria-live="polite" className="rounded-2xl border border-border bg-[var(--reader-paper)] p-4 xl:sticky xl:top-24">
            {selected ? (
               <div>
                  <p className="m-0 text-xs font-semibold tracking-[0.08em] text-muted-foreground uppercase">{selected.subdomain.title}</p>
                  <h2 className="m-0 mt-1 text-subsection wrap-anywhere font-[family-name:var(--font-reader-serif)]">{selected.design.title}</h2>
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                     <AccessMark access={selected.design.access} />
                     <Status contentId={selected.design.id} />
                  </div>
                  {selected.design.summary ? <p className="mt-3 mb-0 text-supporting text-pretty text-muted-foreground">{selected.design.summary}</p> : null}
                  <div className="mt-4 flex flex-wrap items-center gap-2">
                     <Button asChild className="min-h-11 bg-[var(--track-ink)] text-background hover:bg-[var(--track-ink)] hover:opacity-90">
                        <PendingLink href={selected.design.href}>
                           Open design
                           <ArrowRight aria-hidden="true" />
                        </PendingLink>
                     </Button>
                     <Button type="button" variant="outline" className="min-h-11" onClick={clearSelection}>
                        <X aria-hidden="true" />
                        Clear
                     </Button>
                  </div>
               </div>
            ) : (
               <div>
                  <p className="m-0 text-xs font-semibold tracking-[0.08em] text-muted-foreground uppercase">How to read it</p>
                  <p className="mt-2 mb-0 text-supporting text-pretty text-muted-foreground">
                     Columns are the Track’s subdomains. Select a design to see it here; nothing moves you to another page until you press Open design.
                  </p>
               </div>
            )}
         </aside>
      </div>
   );
}
