import { notFound, redirect } from "next/navigation";
import { PracticeGate } from "@/components/practice-workspace/PracticeGate";
import { CompareAttempts } from "@/components/review-progress/CompareAttempts";
import { hasSession } from "@/app/prepare/hasSession";
import { practiceEnabled } from "@/lib/practice-flag";

export const dynamic = "force-dynamic";

const ATTEMPT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function ComparePairPage({ params }: { params: Promise<{ id: string; other: string }> }) {
   if (!practiceEnabled()) notFound();
   const { id, other } = await params;
   if (!ATTEMPT_ID.test(id) || !ATTEMPT_ID.test(other)) notFound();
   const path = `/practice/attempts/${encodeURIComponent(id)}/compare/${encodeURIComponent(other)}`;
   if (!(await hasSession())) redirect(`/login?redirect=${encodeURIComponent(path)}`);
   return (
      <main className="mx-auto max-w-reading px-4 py-8 md:px-6">
         <PracticeGate apiUrl={process.env.NEXT_PUBLIC_API_URL || null} signInRedirect={path}>
            <CompareAttempts attemptId={id} otherAttemptId={other} />
         </PracticeGate>
      </main>
   );
}
