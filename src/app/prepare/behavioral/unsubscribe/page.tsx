import type { Metadata } from "next";
import { PageContainer } from "@/components/layout/PageContainer";
import { UnsubscribeClient } from "@/components/behavioral-v2/UnsubscribeClient";
import "@/components/prepare/prepare-frame.css";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
    title: "Unsubscribe from weekly check-in email | InterviewNotes",
    robots: { index: false, follow: false },
};

/**
 * Public tokenized unsubscribe endpoint UI. It intentionally does not require a session and is not capability-flag
 * gated: a link must keep working after the email capability is switched off. The POST happens only after a click.
 */
export default async function UnsubscribePage({ searchParams }: { searchParams: Promise<{ token?: string | string[] }> }) {
    const value = (await searchParams).token;
    const token = Array.isArray(value) ? value[0] : value;
    return (
        <div data-prepare className="min-h-[calc(100vh-4rem)]">
            <PageContainer as="main" className="flex min-h-[calc(100vh-4rem)] items-center py-8 md:py-12">
                <UnsubscribeClient token={token || null} apiUrl={process.env.NEXT_PUBLIC_API_URL || null} />
            </PageContainer>
        </div>
    );
}
