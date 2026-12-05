import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { PrepareFrame } from "@/components/prepare/PrepareFrame";
import { collectionSummaries, workspaceLabels } from "@/lib/prep/collections";
import { prepEnabled } from "@/lib/prep-flag";
import { PREPARE_HREF } from "@/lib/primary-navigation";
import { hasSession } from "./hasSession";
import { loadItemTitles } from "./itemTitles";
import { PrepareWorkspace } from "./PrepareWorkspace";

// Personal data is per user: the page reads the session and is never built or cached statically.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
    title: "Prepare | InterviewNotes",
    robots: { index: false, follow: false },
};

// Flag off: not found, before any session is read. Signed out: sign-in, returning here (P7-D-016, P6-R-051).
export default async function PreparePage() {
    if (!prepEnabled()) notFound();
    if (!(await hasSession())) redirect(`/login?redirect=${encodeURIComponent(PREPARE_HREF)}`);

    // Each company answer's collection and group, from the registry alone: no catalog read happens here.
    const labels = workspaceLabels();
    // Each collection's title and counts for the start section: the same registry, so no catalog read either.
    const collections = collectionSummaries();
    // Public Lesson and Problem titles for the Continue card and bookmarks: list metadata, nothing about this learner.
    // Not awaited: the workspace and its own reads start at once; only the Continue card and bookmarks wait for the titles.
    const titles = loadItemTitles().catch(() => null);

    // The browser calls the API directly with the user's token (P7-D-009), so it needs a public base URL.
    return (
        <PrepareFrame section="answers">
            <PrepareWorkspace apiUrl={process.env.NEXT_PUBLIC_API_URL || null} labels={labels} collections={collections} titles={titles} />
        </PrepareFrame>
    );
}
