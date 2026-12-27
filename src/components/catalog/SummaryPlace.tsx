import { CatalogBody } from "@/components/catalog/CatalogBody";
import { SummaryDisclosure } from "@/components/catalog/SummaryDisclosure";
import type { CatalogSection } from "@/lib/catalog/types";

/**
 * The closed summary place (RD-1 §6, owner-approved wording 2026-12-27): the Problem's one summary — the worked
 * answer in at most five lines — at the top of the Problem, with the spoiler warning in the visible title. A native
 * disclosure: closed in the server-rendered page, openable without JavaScript, and never closed again once the
 * reader opened it. It is a review surface only; practice never carries it, wherever it is released. The body stays
 * server-rendered — the client chrome is the disclosure alone — so the reading pipeline never enters the client
 * bundle.
 */
export function SummaryPlace({
   section,
   stayOnDeployment,
   seniorities = [],
   access,
   owner,
}: {
   section: CatalogSection;
   stayOnDeployment: boolean;
   /** The seniorities the Problem targets — empty means Practice is never offered here. */
   seniorities?: readonly string[];
   /** The catalog access of the item: a non-free Problem is not practised in v1. */
   access?: string;
   /** Test injection only; production follows the session live. */
   owner?: string | null;
}) {
   return (
      <SummaryDisclosure seniorities={seniorities} access={access} owner={owner}>
         <CatalogBody body={section.body} stayOnDeployment={stayOnDeployment} />
      </SummaryDisclosure>
   );
}
