import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { PrepareFrame } from "@/components/prepare/PrepareFrame";
import { BehavioralWorkspace } from "@/components/behavioral-v2/BehavioralWorkspace";
import { VIEWS, type View } from "@/components/behavioral-v2/views";
import { behavioralCatalog } from "@/lib/behavioral-v2/catalog";
import { behavioralV2Enabled, behavioralV2ImportEnabled, behavioralV2JdFitEnabled, behavioralV2MissionsEnabled, behavioralV2RecallEnabled, behavioralV2CheckInEnabled, behavioralV2PromotionEnabled, behavioralV2Source, behavioralV2TextMockEnabled, behavioralV2VoiceEnabled } from "@/lib/behavioral-v2/flag";
import { prepEnabled } from "@/lib/prep-flag";
import { hasSession } from "../hasSession";
import { PREPARE_BEHAVIORAL_HREF } from "./href";
import "@/components/prepare/prepare-frame.css";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
    title: "Behavioral preparation (preview) | InterviewNotes",
    robots: { index: false, follow: false },
};

/**
 * Behavioral V2 Level 1/2 integration candidate (specs `behavioral-v2/`). Both flags off: not found, before any session is
 * read. Against the API it needs a session; on the local fake (the default source) nothing leaves the browser.
 */
export default async function BehavioralPage({ searchParams }: { searchParams: Promise<{ view?: string | string[]; practice_session?: string | string[] }> }) {
    if (!prepEnabled() || !behavioralV2Enabled()) notFound();
    const source = behavioralV2Source();
    const params = await searchParams;
    if (source === "api" && !(await hasSession())) {
        const query = new URLSearchParams();
        for (const [key, value] of Object.entries(params)) {
            if (Array.isArray(value)) for (const item of value) query.append(key, item);
            else if (value) query.set(key, value);
        }
        const suffix = query.size ? `?${query.toString()}` : "";
        redirect(`/login?redirect=${encodeURIComponent(`${PREPARE_BEHAVIORAL_HREF}${suffix}`)}`);
    }
    const missionsEnabled = behavioralV2MissionsEnabled();
    const recallEnabled = behavioralV2RecallEnabled();
    const textMockEnabled = behavioralV2TextMockEnabled();
    const voiceEnabled = behavioralV2VoiceEnabled();
    const checkInEnabled = behavioralV2CheckInEnabled();
    const promotionEnabled = behavioralV2PromotionEnabled();
    const view = params.view;
    const practiceSession = Array.isArray(params.practice_session) ? params.practice_session[0] : params.practice_session;
    const initialView: View = VIEWS.find((v) => v === view && (v !== "missions" || missionsEnabled) && (v !== "recall" || recallEnabled) && (v !== "practice" || textMockEnabled) && (v !== "checkin" || checkInEnabled) && (v !== "promotion" || promotionEnabled)) ?? "timeline";
    const { competencies, questions, questionsReadable } = await behavioralCatalog();

    return (
        <PrepareFrame section="behavioral">
            <header className="mb-6 space-y-2">
                <p className="text-muted-foreground text-sm">Prepare · Preview</p>
                <h1 className="text-h2 font-semibold">Behavioral preparation</h1>
                <p className="text-muted-foreground max-w-2xl text-body">
                    One record of your experiences. The timeline holds what happened, the story map ties stories to confirmed facts and
                    competencies, and readiness shows what to prepare next.{missionsEnabled ? " Company plans turn that coverage into an interview checklist." : ""}{textMockEnabled ? ` Text mock practice keeps transcript text only${voiceEnabled ? "; voice uses a separate consent and the local fake" : ""}.` : ""}
                </p>
                {source === "fake" ? (
                    <p className="max-w-2xl rounded-lg border border-dashed border-border px-3 py-2 text-sm">
                        Local preview: data stays in this browser, the sample is synthetic, and no AI service is called.
                    </p>
                ) : null}
            </header>
            <BehavioralWorkspace
                source={source}
                apiUrl={process.env.NEXT_PUBLIC_API_URL || null}
                competencies={competencies}
                questions={questions}
                questionsReadable={questionsReadable}
                jdFitEnabled={behavioralV2JdFitEnabled()}
                importEnabled={behavioralV2ImportEnabled()}
                recallEnabled={recallEnabled}
                checkInEnabled={checkInEnabled}
                promotionEnabled={promotionEnabled}
                initialView={initialView}
                initialPracticeSessionId={initialView === "practice" ? practiceSession ?? null : null}
                missionsEnabled={missionsEnabled}
                textMockEnabled={textMockEnabled}
                voiceEnabled={voiceEnabled}
            />
        </PrepareFrame>
    );
}
