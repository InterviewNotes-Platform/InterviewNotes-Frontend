import { ImageResponse } from "next/og";
import { getCatalogItemMeta, getCatalogTrack } from "@/lib/catalog/client";
import { catalogHref } from "@/lib/catalog/routes";
import { OG_IMAGE, SITE_ORIGIN } from "@/lib/seo";

// The link-preview card of one published item or Track, in the layout of the default card (public/og-image.png).
export const dynamic = "force-dynamic";

const LABEL = { lesson: "Lesson", knowledge: "Knowledge", problem: "Problem", track: "Track" } as const;

export async function GET(_request: Request, { params }: { params: Promise<{ type: string; slug: string }> }): Promise<Response> {
   const { type, slug } = await params;
   if (!Object.hasOwn(LABEL, type) || !catalogHref(`${type}.${slug}`)) return new Response(null, { status: 404 });
   const kind = type as keyof typeof LABEL;
   const result = kind === "track" ? await getCatalogTrack(slug) : await getCatalogItemMeta(kind, slug);
   if (result.status === "notFound" || result.status === "retired") return new Response(null, { status: 404 });
   // An API that cannot answer right now still yields a card: the default one.
   if (result.status !== "ok") return new Response(null, { status: 307, headers: { Location: "/og-image.png", "Cache-Control": "no-store" } });
   const { title } = result.data;

   return new ImageResponse(
      (
         <div style={{ display: "flex", flexDirection: "column", justifyContent: "flex-end", width: "100%", height: "100%", padding: "80px", background: "#faf7f2", color: "#1c1917" }}>
            <div style={{ display: "flex", fontSize: 34, fontWeight: 700, letterSpacing: 4, color: "#8a6d3b" }}>
               <span style={{ marginRight: -8 }}>INTERVIEW</span><span style={{ color: "#b8892f" }}>NOTES</span>
            </div>
            <div style={{ display: "flex", marginTop: 32, fontSize: title.length > 60 ? 60 : 76, lineHeight: 1.15 }}>{title}</div>
            <div style={{ display: "flex", marginTop: 40, fontSize: 30, color: "#57534e" }}>{`${LABEL[kind]} · ${new URL(SITE_ORIGIN).host}`}</div>
         </div>
      ),
      { width: OG_IMAGE.width, height: OG_IMAGE.height, headers: { "Cache-Control": "public, max-age=3600" } },
   );
}
