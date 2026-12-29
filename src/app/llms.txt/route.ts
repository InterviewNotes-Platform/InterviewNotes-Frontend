import { listAllCatalogItems } from "@/lib/catalog/all";
import { listCatalogTracks } from "@/lib/catalog/client";
import { isPreview } from "@/lib/catalog/preview";
import { catalogEntryHref } from "@/lib/catalog/routes";
import { SITE_NAME, absoluteUrl } from "@/lib/seo";

// The index AI assistants may read (llmstxt.org). Built per request, so published content appears without a deploy.
export const dynamic = "force-dynamic";

const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();

type Entry = { id: string; type: string; slug: string; title: string; summary: string };

function section(heading: string, entries: readonly Entry[]): string[] {
   const lines = entries.flatMap((entry) => {
      const href = catalogEntryHref(entry);
      return href ? [`- [${oneLine(entry.title)}](${absoluteUrl(href)}): ${oneLine(entry.summary)}`] : [];
   });
   return lines.length ? ["", `## ${heading}`, "", ...lines] : [];
}

export async function GET(): Promise<Response> {
   if (isPreview()) return new Response(null, { status: 404 });
   const [tracks, all] = await Promise.all([listCatalogTracks(), listAllCatalogItems()]);
   // A partial index would read as the whole catalog, so a failed read is "try again", never a shorter file.
   if (tracks.status !== "ok" || !all.complete) return new Response(null, { status: 503, headers: { "Retry-After": "60" } });
   const free = all.items.filter((item) => item.access === "free");
   const body = [
      `# ${SITE_NAME}`,
      "",
      "> Structured learning tracks, knowledge entries and interview problems for ML and AI engineering interviews.",
      "",
      "Every Lesson, Problem and Knowledge entry listed here is free to read. Premium content is not listed.",
      ...section("Tracks", tracks.data.tracks.map((track) => ({ ...track, type: "track" }))),
      ...section("Lessons", free.filter((item) => item.type === "lesson")),
      ...section("Problems", free.filter((item) => item.type === "problem")),
      ...section("Knowledge", free.filter((item) => item.type === "knowledge")),
      "",
   ].join("\n");
   return new Response(body, { headers: { "Content-Type": "text/plain; charset=utf-8" } });
}
