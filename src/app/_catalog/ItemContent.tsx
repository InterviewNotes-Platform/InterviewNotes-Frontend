import type { ReactNode } from "react";
import { CatalogBody, type ReadingMode } from "@/components/catalog/CatalogBody";
import { LockedParts } from "@/components/catalog/LockedParts";
import { LessonInteractiveBody } from "@/components/learning/LessonInteractiveBody";
import type { CatalogItem } from "@/lib/catalog/types";

interface ItemContentProps {
   item: CatalogItem;
   stayOnDeployment: boolean;
   /** A Lesson's reading mode, applied to its body only: sections carry no headings of their own. */
   reading?: ReadingMode;
   /** Lessons enhance their body's anchored figures with the shared interaction renderer (contract v0 §6.1). */
   interactiveBody?: boolean;
}

/** Says only that something was left out for this caller: never which sections, so nothing about them is exposed. */
export function WithheldNote({ children = "Some sections of this content are premium and are not included in your access." }: { children?: ReactNode }) {
   return (
      <p role="note" className="mt-8 mb-0 rounded-lg bg-surface p-4 text-supporting text-muted-foreground">
         {children}
      </p>
   );
}

/** What the API released for this caller: the body, then each authorized section, and a note if some were withheld. */
export function ItemContent({ item, stayOnDeployment, reading, interactiveBody = false }: ItemContentProps) {
   return (
      <>
         {item.body ? (
            interactiveBody ? (
               <LessonInteractiveBody item={item} stayOnDeployment={stayOnDeployment} reading={reading} />
            ) : (
               <CatalogBody body={item.body} stayOnDeployment={stayOnDeployment} reading={reading} />
            )
         ) : null}
         {item.sections.map((section) => (
            <section key={section.id} id={section.id}>
               {section.title ? <h2 className="mt-12 mb-4 text-section text-balance">{section.title}</h2> : null}
               <CatalogBody body={section.body} stayOnDeployment={stayOnDeployment} />
            </section>
         ))}
         {item.sections_withheld ? <WithheldNote /> : null}
         <LockedParts entries={item.locked_parts ?? []} />
      </>
   );
}
