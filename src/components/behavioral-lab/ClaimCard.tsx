"use client";

import { Check, PencilLine, X } from "lucide-react";
import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import type { Claim, ClaimKind, Provenance } from "@/lib/experience-graph/types";

export const PROVENANCE_LABEL: Record<Provenance, string> = {
    manual: "You wrote this",
    ai_capture: "Suggested from your capture conversation",
    resume_import: "Suggested from your résumé import",
    debrief: "Suggested from your debrief",
    check_in: "Suggested from your weekly check-in",
};

/**
 * One suggested fact awaiting the user's decision. Nothing a suggestion says counts until the user confirms it, as written
 * or edited; rejecting removes it from every view.
 */
const isOutcome = (kind: ClaimKind) => kind === "result" || kind === "metric";

export function ClaimCard({ claim, onDecide }: { claim: Claim; onDecide: (status: "confirmed" | "rejected", text?: string, kind?: ClaimKind) => void }) {
    const [editing, setEditing] = useState(false);
    // The suggested kind is a guess; the user decides whether the fact is an outcome, which is what grounds a story.
    const [outcome, setOutcome] = useState(isOutcome(claim.kind));
    const kind: ClaimKind = outcome === isOutcome(claim.kind) ? claim.kind : outcome ? "result" : "action";
    const [draft, setDraft] = useState(claim.text);
    const id = useId();
    return (
        <div className="rounded-lg border border-dashed border-[var(--primary-text)]/60 bg-card p-3" aria-labelledby={`${id}-t`} role="group">
            <p className="text-xs font-medium uppercase tracking-wide text-[var(--primary-text)]">Unconfirmed · {PROVENANCE_LABEL[claim.provenance]}
                {claim.sensitivity === "confidential" ? " · Confidential" : ""}
            </p>
            {editing ? (
                <>
                    <label htmlFor={`${id}-e`} className="sr-only">
                        Edit this fact before confirming
                    </label>
                    <textarea
                        id={`${id}-e`}
                        value={draft}
                        onChange={(e) => setDraft(e.target.value)}
                        rows={2}
                        className="mt-2 w-full rounded-md border border-border bg-background p-2 text-sm"
                    />
                </>
            ) : (
                <p id={`${id}-t`} className="mt-1 text-sm">
                    {claim.text}
                </p>
            )}
            {claim.sourceExcerpt ? <p className="mt-1 text-xs text-muted-foreground">Your words: {claim.sourceExcerpt}</p> : null}
            <label className="mt-2 flex items-start gap-2 text-xs">
                <input type="checkbox" checked={outcome} onChange={(e) => setOutcome(e.target.checked)} className="mt-0.5" />
                This is a result or measured outcome
            </label>
            <div className="mt-2 flex flex-wrap gap-2">
                {editing ? (
                    <Button size="sm" onClick={() => onDecide("confirmed", draft, kind)} disabled={!draft.trim()}>
                        <Check aria-hidden /> Save and confirm
                    </Button>
                ) : (
                    <>
                        <Button size="sm" onClick={() => onDecide("confirmed", undefined, kind)} aria-label={`Confirm: ${claim.text}`}>
                            <Check aria-hidden /> Confirm
                        </Button>
                        <Button size="sm" variant="outline" onClick={() => setEditing(true)} aria-label={`Edit: ${claim.text}`}>
                            <PencilLine aria-hidden /> Edit
                        </Button>
                    </>
                )}
                <Button size="sm" variant="ghost" onClick={() => onDecide("rejected")} aria-label={`Not accurate: ${claim.text}`}>
                    <X aria-hidden /> Not accurate
                </Button>
            </div>
        </div>
    );
}

const COVERAGE_STYLE = {
    covered: "bg-emerald-50 text-emerald-900 border-emerald-300 dark:bg-emerald-950 dark:text-emerald-200 dark:border-emerald-800",
    thin: "bg-amber-50 text-amber-900 border-amber-300 dark:bg-amber-950 dark:text-amber-200 dark:border-amber-800",
    gap: "bg-muted text-muted-foreground border-border",
} as const;

const COVERAGE_LABEL = { covered: "Covered · 2+ stories", thin: "Thin · 1 story", gap: "Gap · no confirmed story" } as const;

export function CoverageBadge({ coverage, short = false }: { coverage: keyof typeof COVERAGE_STYLE; short?: boolean }) {
    return (
        <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium ${COVERAGE_STYLE[coverage]}`}>
            {short ? coverage[0].toUpperCase() + coverage.slice(1) : COVERAGE_LABEL[coverage]}
        </span>
    );
}
