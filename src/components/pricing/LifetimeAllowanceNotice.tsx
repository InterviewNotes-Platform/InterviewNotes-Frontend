import Link from "next/link";
import { DISCLOSURE_SLOTS, LIFETIME_AI_ALLOWANCES_HREF } from "@/lib/legal/legalDocuments";

/**
 * The Lifetime AI-allowance notice (owner decision: Lifetime pricing requires a visible explanation of
 * its finite AI allowance; do not invent the quantity). Renders the keyed disclosure wording with its
 * link to the Lifetime terms' "AI usage allowances" section. While the wording is empty this renders
 * nothing at all — and the Lifetime purchase path stays closed (`lifetimePurchaseOpen`).
 */
export function LifetimeAllowanceNotice() {
   const content = DISCLOSURE_SLOTS.pricing_lifetime_ai_limit;
   if (content.paragraphs.length === 0) return null;
   return (
      <p data-lifetime-allowance-notice="" className="m-0 mt-2 text-supporting text-pretty text-foreground">
         {content.paragraphs[0]}{" "}
         <Link href={LIFETIME_AI_ALLOWANCES_HREF} className="font-medium text-foreground underline underline-offset-4">
            AI usage allowances
         </Link>
      </p>
   );
}
