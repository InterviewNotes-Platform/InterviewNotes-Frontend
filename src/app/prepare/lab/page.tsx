import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { BehavioralLab, type LabView } from "@/components/behavioral-lab/BehavioralLab";
import { behavioralLabEnabled } from "@/lib/behavioral-lab-flag";

export const metadata: Metadata = {
    title: "Behavioral V2 lab | InterviewNotes",
    robots: { index: false, follow: false },
};

const VIEWS: readonly LabView[] = ["timeline", "mission", "graph"];

// Prototype only: renders a fictional sample graph, reads no session and calls no API.
export default async function BehavioralLabPage({ searchParams }: { searchParams: Promise<{ view?: string | string[] }> }) {
    if (!behavioralLabEnabled()) notFound();
    const view = (await searchParams).view;
    const initial = VIEWS.find((v) => v === view) ?? "timeline";
    return <BehavioralLab initialView={initial} />;
}
