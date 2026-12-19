"use client";

import { useRouter } from "next/navigation";
import { mayLeave } from "@/lib/leave-guard";
import { createClient } from "@/lib/supabase/client";

/** Log out from the site chrome: unsaved work may refuse, then the learner lands on the homepage. */
export function useSignOut(): () => Promise<void> {
   const router = useRouter();
   return async () => {
      if (!(await mayLeave())) return;
      await createClient().auth.signOut();
      router.push("/");
      router.refresh();
   };
}
