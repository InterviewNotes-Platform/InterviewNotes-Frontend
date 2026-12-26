import { createClient } from "@/lib/supabase/client";
import type { PreparationRepository } from "./repository";
import { createPreparationClient } from "./real-client";

async function sessionToken(): Promise<string | null> {
   const { data } = await createClient().auth.getSession();
   return data.session?.access_token ?? null;
}

let shared: PreparationRepository | null | undefined;

/**
 * The real preparation client — the one stable object every screen shares. It exists when the build carries a
 * public API URL; without one there is no client, the seam answers null and every preparation page says the
 * space is not available right now. The object is created once for the process's life, so a screen holding it
 * never re-reads on a re-render: the object identity never changes. Reads authenticate per request with the
 * signed-in learner's Supabase token; the token itself is never stored here.
 *
 * Client components call this seam directly — a server page must not pass the repository through the
 * server-to-client boundary, because an object with methods does not serialize (the page shells render the
 * client component, and a test injects its fixture-backed repository through the optional prop instead).
 */
export function preparationRepository(): PreparationRepository | null {
   if (shared === undefined) {
      const apiUrl = process.env.NEXT_PUBLIC_API_URL?.trim() ?? "";
      shared = apiUrl ? createPreparationClient({ baseUrl: apiUrl, getAccessToken: sessionToken }) : null;
   }
   return shared;
}
