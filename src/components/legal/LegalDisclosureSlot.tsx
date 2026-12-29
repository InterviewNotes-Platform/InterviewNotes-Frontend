import { DISCLOSURE_SLOTS, type DisclosureSlotKey } from "@/lib/legal/legalDocuments";

/**
 * A disclosure slot for checkout and account surfaces (owner commercial addendum: checkout/account
 * disclosures are prepared as structure, nothing unapproved published). While the slot's content
 * is empty — as every slot is until the centrally reviewed wording lands — this renders nothing
 * at all and leaves no visual trace.
 */
export function LegalDisclosureSlot({ slot }: { slot: DisclosureSlotKey }) {
   // foreground ink per design review: a disclosure is primary content, not secondary metadata.
   const content = DISCLOSURE_SLOTS[slot];
   if (content.paragraphs.length === 0) return null;
   return (
      <div data-legal-disclosure={slot} id={`legal-disclosure-${slot}`} className="text-supporting text-foreground">
         {content.paragraphs.map((paragraph, index) => (
            <p key={index} className="m-0 mt-1 first:mt-0">
               {paragraph}
            </p>
         ))}
      </div>
   );
}
