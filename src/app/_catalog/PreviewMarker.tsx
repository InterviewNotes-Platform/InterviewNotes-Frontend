import type { Metadata } from "next";
import { isPreview } from "@/lib/catalog/preview";

/** A preview page is never indexed or followed, whatever else its metadata says, and publishes no production URL. */
export function withPreviewRobots(metadata: Metadata): Metadata {
   if (!isPreview()) return metadata;
   const rest = { ...metadata };
   delete rest.alternates;
   delete rest.openGraph;
   delete rest.twitter;
   return { ...rest, robots: { index: false, follow: false } };
}

/** `<` is escaped so no title or summary can close the script element. A preview publishes none. */
export function JsonLd({ data }: { data: object | null }) {
   if (!data || isPreview()) return null;
   return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, "\\u003c") }} />;
}

/** Rendered on the server so it is in the HTML itself; nothing about the environment is named. */
export function PreviewMarker() {
   if (!isPreview()) return null;
   return (
      <aside
         aria-label="Preview"
         className="sticky top-16 z-40 border-b border-border bg-foreground px-6 py-2 text-center text-sm text-background"
      >
         <strong className="font-semibold uppercase tracking-wide">Preview</strong>
         <span> · Reviewer view. This is not the live site.</span>
      </aside>
   );
}
