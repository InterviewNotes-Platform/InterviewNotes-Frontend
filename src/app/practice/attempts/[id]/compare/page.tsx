import { notFound, redirect } from "next/navigation";
import { PracticeGate } from "@/components/practice-workspace/PracticeGate";
import { CompareAttempts } from "@/components/review-progress/CompareAttempts";
import { hasSession } from "@/app/prepare/hasSession";
import { practiceEnabled } from "@/lib/practice-flag";

export const dynamic = "force-dynamic";

const ATTEMPT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function CompareEntryPage({ params }: { params: Promise<{ id: string }> }) {
   if (!practiceEnabled()) notFound();
   const { id } = await params;
   if (!ATTEMPT_ID.test(id)) notFound();
   if (!(await hasSession())) redirect(`/login?redirect=${encodeURIComponent(`/practice/attempts/${encodeURIComponent(id)}/compare`)}`);
   return (
      <main className="mx-auto max-w-reading px-4 py-8 md:px-6">
         <PracticeGate apiUrl={process.env.NEXT_PUBLIC_API_URL || null} signInRedirect={`/practice/attempts/${encodeURIComponent(id)}/compare`}>
            <CompareAttempts attemptId={id} />
         </PracticeGate>
      </main>
   );
}
