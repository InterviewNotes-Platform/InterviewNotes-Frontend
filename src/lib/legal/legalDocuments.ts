/**
 * The commercial legal-document structure prepared for the centrally written policy wording
 * (owner commercial addendum of 23 December 2026, specs#283 comment 7994947441: terms, privacy,
 * refund/cancellation, subscription/auto-renewal, AI data use, cookies/storage, export/deletion,
 * support/grievance, intellectual property and Lifetime terms are drafted centrally with legal
 * review — no lane writes policy wording, refund promises, company registration details, tax
 * identifiers, support addresses or ownership claims).
 *
 * This module is structure only. Every document is a keyed list of section slots with EMPTY
 * content: nothing here is policy wording, and nothing renders to learners while a slot is empty.
 * When the approved wording exists it lands here as slot content, in one reviewed change, without
 * touching the page machinery. Adding wording is a content decision, never a mechanical one.
 *
 * The existing Privacy & AI Use page (`/privacy`) is factual and already published; it is indexed
 * here so the structure acknowledges it instead of duplicating it.
 */

export interface LegalSectionSlot {
   /** Stable machine key, used by tests and by future content review references. */
   key: string;
   /** Structural heading only — the owner's own enumeration, not policy wording. */
   heading: string;
   /** Approved wording paragraphs. Empty until the centrally reviewed wording lands. */
   paragraphs: readonly string[];
}

export interface LegalDocument {
   /** Machine id and the `[document]` route segment under `/legal`. */
   id: string;
   /** Structural page title — the document's name, not a policy claim. */
   title: string;
   /** Publication version and effective date. Null until the document is approved; both render with the wording. */
   version: string | null;
   effectiveDate: string | null;
   sections: readonly LegalSectionSlot[];
}

function slots(entries: readonly (readonly [string, string])[]): LegalSectionSlot[] {
   return entries.map(([key, heading]) => ({ key, heading, paragraphs: [] }));
}

export const LEGAL_DOCUMENTS: readonly LegalDocument[] = [
   {
      id: "terms",
      title: "Terms of Service",
      version: null,
      effectiveDate: null,
      sections: slots([
         ["agreement", "The agreement"],
         ["accounts", "Accounts"],
         ["acceptable-use", "Acceptable use"],
         ["service-availability", "Service availability"],
         ["liability", "Liability"],
      ]),
   },
   {
      id: "refunds",
      title: "Refund and Cancellation Policy",
      version: null,
      effectiveDate: null,
      sections: slots([
         ["cancellation", "Cancellation"],
         ["refunds", "Refunds"],
         ["how-to-request", "How to request"],
      ]),
   },
   {
      id: "subscription",
      title: "Subscription and Auto-Renewal",
      version: null,
      effectiveDate: null,
      sections: slots([
         ["renewal", "Automatic renewal"],
         ["cancellation", "Stopping renewal"],
         ["price-changes", "Price changes"],
      ]),
   },
   {
      id: "account-data",
      title: "Account Export and Deletion",
      version: null,
      effectiveDate: null,
      sections: slots([
         ["export", "Exporting your data"],
         ["deletion", "Deleting your data"],
      ]),
   },
   {
      id: "support",
      title: "Support and Grievance",
      version: null,
      effectiveDate: null,
      sections: slots([
         ["contact", "Contacting support"],
         ["grievance", "Grievance handling"],
      ]),
   },
   {
      id: "intellectual-property",
      title: "Intellectual Property and Educational Content",
      version: null,
      effectiveDate: null,
      sections: slots([
         ["ownership", "Content ownership"],
         ["permitted-use", "Permitted use of educational content"],
      ]),
   },
   {
      id: "lifetime",
      title: "Lifetime Membership",
      version: null,
      effectiveDate: null,
      sections: slots([
         ["scope", "What Lifetime covers"],
         ["ai-allowances", "AI usage allowances"],
      ]),
   },
];

/** Disclosure slots for checkout and account surfaces: keyed positions where centrally approved
    disclosure wording will render. Empty content renders nothing at all, so the slots are inert
    structure until the wording lands. */
export const DISCLOSURE_SLOTS = {
   checkout_annual_renewal: { key: "checkout_annual_renewal", paragraphs: [] as readonly string[] },
   checkout_purchase_consent: { key: "checkout_purchase_consent", paragraphs: [] as readonly string[] },
   account_billing_cancellation: { key: "account_billing_cancellation", paragraphs: [] as readonly string[] },
   account_data_controls: { key: "account_data_controls", paragraphs: [] as readonly string[] },
   /* The Lifetime AI-allowance notice (owner decision 24 December: Lifetime pricing requires a visible
      explanation of its finite AI allowance; do not invent the quantity). The line below is the design
      re-review's dictated content — no number, no "unlimited" — standing in until the central legal
      draft's lifetime#ai-allowances wording lands, at which point this constant is replaced, not edited
      in spirit. While it is empty nothing renders AND the Lifetime purchase path stays closed. */
   pricing_lifetime_ai_limit: {
      key: "pricing_lifetime_ai_limit",
      paragraphs: ["Lifetime covers learning content permanently. AI features have a finite allowance."] as readonly string[],
   },
} as const;

/** Where the Lifetime allowance notice links: the Lifetime terms' "AI usage allowances" section. */
export const LIFETIME_AI_ALLOWANCES_HREF = "/legal/lifetime#ai-allowances";

/** Whether the allowance terms the notice links to are actually readable: the legal pages are enabled
    and the Lifetime document is fully approved. Until both hold the notice shows its sentence without a
    link — a dead link to a 404 is never rendered (design re-check). */
export function lifetimeAllowanceTermsReadable(): boolean {
   if (!legalPagesEnabled()) return false;
   const document = legalDocument("lifetime");
   return document !== null && legalDocumentComplete(document);
}

/** The Lifetime purchase path opens only while the allowance notice carries wording and the allowance
    terms it rests on can actually be read — never before they exist (design re-check). */
export function lifetimePurchaseOpen(): boolean {
   return DISCLOSURE_SLOTS.pricing_lifetime_ai_limit.paragraphs.length > 0 && lifetimeAllowanceTermsReadable();
}

export type DisclosureSlotKey = keyof typeof DISCLOSURE_SLOTS;

export function legalDocument(id: string): LegalDocument | null {
   return LEGAL_DOCUMENTS.find((document) => document.id === id) ?? null;
}

/** Structure activation: default-off, so nothing is published before the approved wording exists. */
export function legalPagesEnabled(): boolean {
   return process.env.NEXT_PUBLIC_LEGAL_PAGES_ENABLED === "true";
}

/**
 * A document renders only once it is fully approved (design review of the structure): every section
 * carries wording and the version and effective date are set. Until then its route 404s — a partial
 * policy is never published.
 */
export function legalDocumentComplete(document: LegalDocument): boolean {
   return Boolean(document.version && document.effectiveDate) && document.sections.length > 0 && document.sections.every((section) => section.paragraphs.length > 0);
}

/** The documents a visitor can open: the only ones a sitemap or canonical URL may name. */
export function publishedLegalDocuments(): LegalDocument[] {
   return legalPagesEnabled() ? LEGAL_DOCUMENTS.filter(legalDocumentComplete) : [];
}
