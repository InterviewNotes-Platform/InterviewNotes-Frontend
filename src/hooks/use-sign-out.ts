"use client";

import { useRouter } from "next/navigation";
import { mayLeave } from "@/lib/leave-guard";
import { createClient } from "@/lib/supabase/client";
import { unmarkPracticed } from "@/lib/practice/practiced";
import { clearInterviewFlag } from "@/lib/preparation/interviewFlag";

/** Log out from the site chrome: unsaved work may refuse, then the learner lands on the homepage. */
export function useSignOut(): () => Promise<void> {
   const router = useRouter();
   return async () => {
      if (!(await mayLeave())) return;
      await createClient().auth.signOut();
      // The practiced record is the signed-in learner's; it leaves with them exactly as the privacy page
      // promises, wherever the next page's own reconciliation would run (Devin Review on the launch layout).
      // The interview line's device flag goes with it (MO-1 v1.1 F4: removed on sign-out).
      unmarkPracticed();
      clearInterviewFlag();
      router.push("/");
      router.refresh();
   };
}
