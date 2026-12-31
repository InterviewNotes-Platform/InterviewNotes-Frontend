/**
 * The DSA curriculum seam and its build flag. The pages render only when the build carries both
 * the preparation experience and `NEXT_PUBLIC_DSA_CURRICULUM_ENABLED` exactly "true" — default off,
 * non-secret, the literal reference lets Next inline it. The repository exists only when the build
 * also carries a public API URL, exactly the preparation seam's rule.
 */

import { createClient } from "@/lib/supabase/client";
import type { DsaRepository } from "./dsa-repository";
import { createDsaClient } from "./dsa-real";

export function dsaCurriculumEnabled(): boolean {
   return process.env.NEXT_PUBLIC_PREP_ENABLED === "true" && process.env.NEXT_PUBLIC_PREPARATION_EXPERIENCE_ENABLED === "true" && process.env.NEXT_PUBLIC_DSA_CURRICULUM_ENABLED === "true";
}

async function sessionToken(): Promise<string | null> {
   const { data } = await createClient().auth.getSession();
   return data.session?.access_token ?? null;
}

let shared: DsaRepository | null | undefined;

/** The one stable object every DSA screen shares — see the preparation seam for why it is a module
    singleton and why a server page never passes it through the server-to-client boundary. */
export function dsaRepository(): DsaRepository | null {
   if (shared === undefined) {
      const apiUrl = process.env.NEXT_PUBLIC_API_URL?.trim() ?? "";
      shared = apiUrl ? createDsaClient({ baseUrl: apiUrl, getAccessToken: sessionToken }) : null;
   }
   return shared;
}

export const PATH_LABELS: Record<string, string> = {
   beginner30: "Beginner 30",
   refresh40: "Refresh 40",
   priority50: "Priority 50",
   core100: "Core 100",
};

export const PATH_ORDER = ["beginner30", "refresh40", "priority50", "core100"] as const;
