"use client";

import { useCallback } from "react";
import { createClient } from "@/lib/supabase/client";
import { QuizPlayer } from "./QuizPlayer";

/**
 * The quiz section mounted at the end of a readable Lesson body (lesson-quiz interaction input §7:
 * inside the existing reader, no navigation or visual-identity change). A Lesson without a quiz —
 * or any caller the routes refuse — shows nothing at all: absence is not an error state, and the
 * backend 404s every quiz route while its own flag is off. Behind default-off
 * NEXT_PUBLIC_LEARNING_QUIZZES_ENABLED; the backend flag remains the activation boundary.
 */

export function quizSectionEnabled(): boolean {
   return process.env.NEXT_PUBLIC_LEARNING_QUIZZES_ENABLED === "true";
}

export function QuizSection({ slug, apiUrl = process.env.NEXT_PUBLIC_API_URL }: { slug: string; apiUrl?: string }) {
   const getAccessToken = useCallback(async () => {
      const { data } = await createClient().auth.getSession();
      return data.session?.access_token ?? null;
   }, []);

   if (!quizSectionEnabled() || !apiUrl) return null;
   return (
      <section aria-label="Lesson quiz" data-quiz-section="" className="mt-10 rounded-xl border border-border bg-card p-4 sm:p-6">
         <QuizPlayer slug={slug} apiUrl={apiUrl} getAccessToken={getAccessToken} />
      </section>
   );
}
