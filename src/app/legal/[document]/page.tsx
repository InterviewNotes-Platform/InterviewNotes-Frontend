import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { withPreviewRobots } from "@/app/_catalog/PreviewMarker";
import { LegalDocumentPage } from "@/components/legal/LegalDocumentPage";
import { LEGAL_DOCUMENTS, legalDocument, legalDocumentComplete, legalPagesEnabled, publishedLegalDocuments } from "@/lib/legal/legalDocuments";
import { pageTitle, publicPageMetadata } from "@/lib/seo";

/**
 * The legal-document structure route. Behind default-off NEXT_PUBLIC_LEGAL_PAGES_ENABLED so
 * nothing is published before the centrally reviewed wording exists (owner commercial addendum);
 * while disabled every document 404s. Only a published document gets a canonical URL and a sitemap
 * entry; navigation and footer links are a design decision and are not added here.
 */

export function generateStaticParams() {
   return LEGAL_DOCUMENTS.map((document) => ({ document: document.id }));
}

export async function generateMetadata({ params }: { params: Promise<{ document: string }> }): Promise<Metadata> {
   const { document: id } = await params;
   const published = publishedLegalDocuments().find((document) => document.id === id);
   if (!published) return {};
   return withPreviewRobots(
      publicPageMetadata({
         title: pageTitle(published.title),
         description: `${published.title} for InterviewNotes, effective ${published.effectiveDate}.`,
         path: `/legal/${published.id}`,
      }),
   );
}

export default async function LegalPage({ params }: { params: Promise<{ document: string }> }) {
   const { document: id } = await params;
   /* Privacy & AI Use is the one disclosure source (owner decision): the retired ai-data-use and cookies
      documents live on as its named subsections, so their routes point at those anchors. */
   if (id === "ai-data-use") redirect("/privacy#ai-processing");
   if (id === "cookies") redirect("/privacy#cookies-and-browser-storage");
   if (!legalPagesEnabled()) notFound();
   const document = legalDocument(id);
   // 404 until every section is approved (design review): a partial or unversioned policy never renders.
   if (!document || !legalDocumentComplete(document)) notFound();
   return <LegalDocumentPage document={document} />;
}
