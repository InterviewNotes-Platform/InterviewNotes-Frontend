/**
 * Browser-side re-verification of a Lesson's free catalog access for paste-back links
 * (contract §3.5: a code is eligible only while the catalog still serves it as Free;
 * stale, unpublished, unknown or no-longer-free codes fail closed as plain text).
 * The catalog client itself is server-only by the catalog boundary, so the browser reads
 * the same public metadata endpoint directly, exactly like the other workspace reads.
 */

export type LessonAccessCheck = "free" | "not-free" | "unknown";

export async function checkLessonFreeAccess(slug: string, signal?: AbortSignal): Promise<LessonAccessCheck> {
   const base = (process.env.NEXT_PUBLIC_API_URL ?? "").replace(/\/$/, "");
   if (!base) return "unknown";
   try {
      const response = await fetch(`${base}/catalog/items/${encodeURIComponent("lesson")}/${encodeURIComponent(slug)}/meta`, { signal });
      if (!response.ok) return "unknown";
      const data: unknown = await response.json();
      if (typeof data === "object" && data !== null && (data as { access?: unknown }).access === "free") return "free";
      return "not-free";
   } catch {
      return "unknown";
   }
}
