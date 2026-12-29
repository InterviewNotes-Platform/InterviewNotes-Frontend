import { cookies } from "next/headers";
import { CatalogItemPage, catalogItemMetadata } from "@/app/_catalog/CatalogItemPage";
import { readReaderPrefs } from "@/lib/reader/readerPrefs";

// The response depends on the caller's session, so it is never built or cached statically.
export const dynamic = "force-dynamic";

interface PageProps {
   params: Promise<{ slug: string }>;
}

export async function generateMetadata({ params }: PageProps) {
   return catalogItemMetadata("knowledge", (await params).slug);
}

export default async function Page({ params }: PageProps) {
   return <CatalogItemPage type="knowledge" slug={(await params).slug} prefs={readReaderPrefs(await cookies())} />;
}
