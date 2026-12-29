import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import { getCatalogItemMeta, getCatalogTrack } from "@/lib/catalog/client";
import { isPreview } from "@/lib/catalog/preview";
import { catalogHref } from "@/lib/catalog/routes";
import { OG_IMAGE, SITE_ORIGIN } from "@/lib/seo";

// The link-preview card of one published item or Track, in the layout of the default card (public/og-image.png):
// the bold sans tracked-out brand label, the serif title and the sans footer line in the same weights and gaps.
export const dynamic = "force-dynamic";

const LABEL = { lesson: "Lesson", knowledge: "Knowledge", problem: "Problem", track: "Track" } as const;

// Every face the card uses is embedded (OFL, licences beside the files): passing `fonts` to ImageResponse
// replaces the built-in default entirely, so a block without an explicit fontFamily would otherwise fall
// to the one embedded serif for the sans brand label and footer too. The site's own faces are system fonts
// no renderer can read at runtime.
const serif = readFileSync(join(process.cwd(), "src/app/og/assets/source-serif-4-latin.ttf"));
const sansRegular = readFileSync(join(process.cwd(), "src/app/og/assets/source-sans-3-latin-regular.ttf"));
const sansBold = readFileSync(join(process.cwd(), "src/app/og/assets/source-sans-3-latin-bold.ttf"));

export async function GET(_request: Request, { params }: { params: Promise<{ type: string; slug: string }> }): Promise<Response> {
   const { type, slug } = await params;
   if (!Object.hasOwn(LABEL, type) || !catalogHref(`${type}.${slug}`)) return new Response(null, { status: 404 });
   const kind = type as keyof typeof LABEL;
   const result = kind === "track" ? await getCatalogTrack(slug) : await getCatalogItemMeta(kind, slug);
   if (result.status === "notFound" || result.status === "retired") return new Response(null, { status: 404 });
   // An API that cannot answer right now still yields a card: the default one.
   if (result.status !== "ok") return new Response(null, { status: 307, headers: { Location: "/og-image.png", "Cache-Control": "no-store" } });
   const { title } = result.data;
   // The longest published title must fit three lines inside the 1040px measure: the sizes step down with length.
   const size = title.length > 64 ? 48 : title.length > 40 ? 60 : 76;

   return new ImageResponse(
      (
         <div style={{ display: "flex", flexDirection: "column", justifyContent: "flex-end", width: "100%", height: "100%", padding: "80px", background: "#faf7f2", color: "#1c1917" }}>
            <div style={{ display: "flex", fontFamily: "Source Sans", fontSize: 34, fontWeight: 700, letterSpacing: 4, color: "#8a6d3b" }}>
               <span>INTERVIEW</span>
               <span style={{ color: "#b8892f" }}>NOTES</span>
            </div>
            <div style={{ display: "flex", marginTop: 28, fontFamily: "Source Serif", fontSize: size, lineHeight: 1.15 }}>{title}</div>
            <div style={{ display: "flex", flexDirection: "column", marginTop: 32 }}>
               <span style={{ fontFamily: "Source Sans", fontSize: 30, fontWeight: 400, color: "#57534e" }}>{`${LABEL[kind]} · ${new URL(SITE_ORIGIN).host}`}</span>
               <span style={{ marginTop: 6, width: 64, height: 4, background: "#b8892f" }} />
            </div>
         </div>
      ),
      {
         width: OG_IMAGE.width,
         height: OG_IMAGE.height,
         fonts: [
            { name: "Source Serif", data: serif, weight: 400, style: "normal" },
            { name: "Source Sans", data: sansRegular, weight: 400, style: "normal" },
            { name: "Source Sans", data: sansBold, weight: 700, style: "normal" },
         ],
         headers: { "Cache-Control": isPreview() ? "private, no-store" : "public, max-age=3600" },
      },
   );
}
