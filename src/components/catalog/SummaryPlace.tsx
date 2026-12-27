import { CatalogBody } from "@/components/catalog/CatalogBody";
import { SummaryDisclosure } from "@/components/practice/SummaryDisclosure";
import type { CatalogSection } from "@/lib/catalog/types";
import { practiceEnabled } from "@/lib/practice-flag";

const KNOWN: readonly string[] = ["junior", "mid", "senior", "staff", "principal"];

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
   // What the server knows never waits for hydration: practice switched off in the build, or a Problem without
   // practice levels or with paid access — the box is served open, so the page never moves after loading. Only
   // signed-out and finished-attempt readers need the later opening.
   const serveOpen = !practiceEnabled() || !seniorities.some((value) => KNOWN.includes(value)) || (access != null && access !== "free");
   return (
      <SummaryDisclosure seniorities={seniorities} access={access} serveOpen={serveOpen} owner={owner} id={section.id}>
         <CatalogBody body={section.body} stayOnDeployment={stayOnDeployment} numberedLists />
      </SummaryDisclosure>
   );
}
