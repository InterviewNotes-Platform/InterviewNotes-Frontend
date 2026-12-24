import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { LegalDocumentPage } from "@/components/legal/LegalDocumentPage";
import { LEGAL_DOCUMENTS, legalDocument, legalDocumentComplete, legalPagesEnabled } from "@/lib/legal/legalDocuments";

/**
 * The legal-document structure route. Behind default-off NEXT_PUBLIC_LEGAL_PAGES_ENABLED so
 * nothing is published before the centrally reviewed wording exists (owner commercial addendum);
 * while disabled every document 404s. The route is deliberately absent from navigation, the
 * footer and the sitemap — discoverability is part of publication, not of structure.
 */

export function generateStaticParams() {
   return LEGAL_DOCUMENTS.map((document) => ({ document: document.id }));
}

export async function generateMetadata({ params }: { params: Promise<{ document: string }> }): Promise<Metadata> {
   const { document: id } = await params;
   const document = legalDocument(id);
   return { title: document ? `${document.title} | InterviewNotes` : "InterviewNotes" };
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
