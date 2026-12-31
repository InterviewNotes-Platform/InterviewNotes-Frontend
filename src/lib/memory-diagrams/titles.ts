/** Resolve a drawing title through the ordinary current catalog metadata lane. The answer is display text only;
    absence, withdrawal, inaccessibility or failure deliberately collapses to the contract's generic title. */
export async function memoryDiagramTitle(baseUrl: string, contentId: string, fetchImpl: typeof fetch = fetch, signal?: AbortSignal): Promise<string> {
   const slash = contentId.indexOf(".");
   if (slash <= 0 || slash === contentId.length - 1) return "A diagram";
   const type = contentId.slice(0, slash);
   const slug = contentId.slice(slash + 1);
   if (!/^[a-z][a-z0-9_]*$/.test(type) || !/^[a-z0-9][a-z0-9._-]*$/i.test(slug)) return "A diagram";
   try {
      const response = await fetchImpl(`${baseUrl.replace(/\/+$/, "")}/catalog/items/${encodeURIComponent(type)}/${encodeURIComponent(slug)}/meta`, { headers: { Accept: "application/json" }, cache: "no-store", credentials: "omit", signal });
      if (!response.ok) return response.status === 404 || response.status === 410 ? "A diagram that is not available now" : "A diagram";
      const body: unknown = await response.json();
      const title = typeof body === "object" && body !== null && !Array.isArray(body) && typeof (body as Record<string, unknown>).title === "string" ? ((body as Record<string, unknown>).title as string).trim() : "";
      return title || "A diagram";
   } catch {
      return "A diagram";
   }
}
