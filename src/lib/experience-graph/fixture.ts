import type { ExperienceGraph } from "./types";

/**
 * A fictional sample engineer for the Behavioral V2 lab. Every name, organization and number below is invented for the
 * prototype and labelled as sample data in the UI; it is never shown as, or mixed with, a real user's record.
 */
export const SAMPLE_TODAY = "2026-12-04";

export const SAMPLE_GRAPH: ExperienceGraph = {
    experiences: [
        { id: "x-payments", kind: "role", title: "Software Engineer II, Payments", organization: "Sample Fintech Co.", startedOn: "2024-03", endedOn: null, summary: "Own the card-authorization service and its on-call rotation." },
        { id: "x-outage", kind: "incident", title: "Authorization latency incident", organization: "Sample Fintech Co.", startedOn: "2025-08", endedOn: "2025-08", summary: "Led the response when authorization latency spiked during a regional failover." },
        { id: "x-migration", kind: "project", title: "Ledger service migration", organization: "Sample Fintech Co.", startedOn: "2025-01", endedOn: "2025-06", summary: "Moved settlement writes from a shared database to a dedicated ledger service." },
        { id: "x-intern", kind: "role", title: "Software Engineering Intern", organization: "Sample Retail Labs", startedOn: "2023-06", endedOn: "2023-09", summary: "Built an internal tool for store inventory reconciliation." },
        { id: "x-mentor", kind: "initiative", title: "Onboarding buddy program", organization: "Sample Fintech Co.", startedOn: "2025-10", endedOn: null, summary: "Started a buddy program for new engineers on the payments team." },
    ],
    claims: [
        { id: "c1", experienceId: "x-outage", kind: "action", text: "I paged the database team and proposed rolling back the connection-pool change.", status: "confirmed", provenance: "manual" },
        { id: "c2", experienceId: "x-outage", kind: "metric", text: "p99 authorization latency returned under 300 ms within 40 minutes.", status: "suggested", provenance: "ai_capture", sourceExcerpt: "…we got latency back to normal in maybe forty minutes…" },
        { id: "c3", experienceId: "x-outage", kind: "lesson", text: "I added a failover load test to the release checklist.", status: "confirmed", provenance: "debrief" },
        { id: "c4", experienceId: "x-migration", kind: "scope", text: "Migration covered settlement writes for three product lines.", status: "confirmed", provenance: "manual" },
        { id: "c5", experienceId: "x-migration", kind: "action", text: "I wrote the dual-write plan and argued against a big-bang cutover.", status: "confirmed", provenance: "manual" },
        { id: "c6", experienceId: "x-migration", kind: "result", text: "Cutover completed with no settlement discrepancies reported.", status: "confirmed", provenance: "check_in" },
        { id: "c7", experienceId: "x-migration", kind: "metric", text: "Reduced nightly reconciliation time by 35%.", status: "suggested", provenance: "resume_import", sourceExcerpt: "Résumé line: “Cut reconciliation time significantly.”" },
        { id: "c8", experienceId: "x-intern", kind: "action", text: "I interviewed four store managers before designing the tool.", status: "confirmed", provenance: "manual" },
        { id: "c9", experienceId: "x-intern", kind: "result", text: "The tool was adopted by the regional operations team.", status: "confirmed", provenance: "manual" },
        { id: "c10", experienceId: "x-mentor", kind: "action", text: "I wrote a first-week checklist and paired with each new hire.", status: "confirmed", provenance: "check_in" },
        { id: "c11", experienceId: "x-mentor", kind: "result", text: "Two new hires shipped their first change in week one.", status: "suggested", provenance: "check_in", sourceExcerpt: "Check-in note: “both of them shipped something in their first week”" },
        { id: "c12", experienceId: "x-payments", kind: "responsibility", text: "Primary on-call for card authorization one week in five.", status: "confirmed", provenance: "manual" },
    ],
    stories: [
        { id: "s-rollback", title: "Calling the rollback during a failover", experienceIds: ["x-outage", "x-payments"], claimIds: ["c1", "c2", "c12"], situation: "Latency spiked during a regional failover while I was on call.", action: "Paged the database team and proposed rolling back the pool change.", result: "Latency recovered; see the suggested metric awaiting confirmation.", lastRehearsedOn: "2026-11-10", p7: { answers: 2 } },
        { id: "s-postmortem", title: "Turning an incident into a release check", experienceIds: ["x-outage"], claimIds: ["c3", "c1"], situation: "After the latency incident, the team had no failover test.", action: "Added a failover load test to the release checklist.", result: "The check now runs on every release.", lastRehearsedOn: null },
        { id: "s-dualwrite", title: "Arguing for dual writes over a big-bang cutover", experienceIds: ["x-migration"], claimIds: ["c4", "c5", "c6"], situation: "The ledger migration plan proposed a single cutover weekend.", action: "Wrote the dual-write plan and made the case against a big-bang cutover.", result: "Cutover completed with no settlement discrepancies reported.", lastRehearsedOn: "2026-11-28" },
        { id: "s-recon", title: "Making reconciliation faster", experienceIds: ["x-migration"], claimIds: ["c4", "c7"], situation: "Nightly reconciliation was slow after the migration.", action: "Profiled and restructured the reconciliation job.", result: "Awaiting a confirmed result.", lastRehearsedOn: null },
        { id: "s-managers", title: "Talking to users before building", experienceIds: ["x-intern"], claimIds: ["c8", "c9"], situation: "Inventory reconciliation was manual and error-prone.", action: "Interviewed four store managers before designing the tool.", result: "The regional operations team adopted the tool.", lastRehearsedOn: "2026-10-02" },
        { id: "s-buddy", title: "Starting a buddy program", experienceIds: ["x-mentor"], claimIds: ["c10", "c11"], situation: "New engineers took weeks to ship a first change.", action: "Wrote a first-week checklist and paired with each new hire.", result: "Awaiting a confirmed result.", lastRehearsedOn: null },
    ],
    competencies: [
        { id: "alp-ownership", framework: "amazon_lp", label: "Ownership" },
        { id: "alp-dive-deep", framework: "amazon_lp", label: "Dive Deep" },
        { id: "alp-bias-for-action", framework: "amazon_lp", label: "Bias for Action" },
        { id: "alp-customer-obsession", framework: "amazon_lp", label: "Customer Obsession" },
        { id: "alp-have-backbone-disagree-and-commit", framework: "amazon_lp", label: "Have Backbone; Disagree and Commit" },
        { id: "alp-hire-and-develop-the-best", framework: "amazon_lp", label: "Hire and Develop the Best" },
        { id: "alp-deliver-results", framework: "amazon_lp", label: "Deliver Results" },
        { id: "googleyness-ambiguity-clarification", framework: "google", label: "Navigating ambiguity and asking good questions" },
        { id: "googleyness-leadership-without-authority", framework: "google", label: "Leadership without formal authority" },
        { id: "googleyness-collaboration-respect-inclusion", framework: "google", label: "Collaboration, respect, and inclusion" },
    ],
    mappings: [
        { storyId: "s-rollback", competencyId: "alp-bias-for-action", strength: "primary", accepted: true },
        { storyId: "s-rollback", competencyId: "alp-ownership", strength: "supporting", accepted: true },
        { storyId: "s-postmortem", competencyId: "alp-ownership", strength: "primary", accepted: true },
        { storyId: "s-postmortem", competencyId: "alp-dive-deep", strength: "supporting", accepted: false },
        { storyId: "s-dualwrite", competencyId: "alp-have-backbone-disagree-and-commit", strength: "primary", accepted: true },
        { storyId: "s-dualwrite", competencyId: "alp-deliver-results", strength: "supporting", accepted: true },
        { storyId: "s-dualwrite", competencyId: "googleyness-leadership-without-authority", strength: "primary", accepted: true },
        { storyId: "s-recon", competencyId: "alp-dive-deep", strength: "primary", accepted: true },
        { storyId: "s-managers", competencyId: "alp-customer-obsession", strength: "primary", accepted: true },
        { storyId: "s-managers", competencyId: "googleyness-ambiguity-clarification", strength: "supporting", accepted: true },
        { storyId: "s-buddy", competencyId: "alp-hire-and-develop-the-best", strength: "primary", accepted: true },
        { storyId: "s-buddy", competencyId: "googleyness-collaboration-respect-inclusion", strength: "primary", accepted: true },
        { storyId: "s-managers", competencyId: "alp-deliver-results", strength: "supporting", accepted: false },
    ],
    questions: [
        { contentId: "lesson.amazon-leadership-principles", questionId: "alp-ownership-01", prompt: "Tell me about a time you took on something outside your area.", competencyId: "alp-ownership" },
        { contentId: "lesson.amazon-leadership-principles", questionId: "alp-dive-deep-01", prompt: "Tell me about a problem you solved by digging into the data.", competencyId: "alp-dive-deep" },
        { contentId: "lesson.amazon-leadership-principles", questionId: "alp-bias-for-action-01", prompt: "Tell me about a decision you made with incomplete information.", competencyId: "alp-bias-for-action" },
        { contentId: "lesson.amazon-leadership-principles", questionId: "alp-have-backbone-disagree-and-commit-01", prompt: "Tell me about a time you disagreed with your team's plan.", competencyId: "alp-have-backbone-disagree-and-commit" },
        { contentId: "lesson.googleyness-and-leadership", questionId: "googleyness-leadership-without-authority-01", prompt: "Tell me about leading without formal authority.", competencyId: "googleyness-leadership-without-authority" },
    ],
    ladder: [
        { id: "l-scope", label: "Leads projects spanning more than one team", claimIds: ["c4", "c5"] },
        { id: "l-ops", label: "Improves operational excellence beyond own service", claimIds: ["c3", "c2"] },
        { id: "l-people", label: "Grows others on the team", claimIds: ["c10", "c11"] },
    ],
    missions: [
        { id: "m-amazon", company: "Amazon", role: "SDE II loop", interviewOn: "2026-12-18", framework: "amazon_lp", competencyIds: ["alp-ownership", "alp-dive-deep", "alp-bias-for-action", "alp-customer-obsession", "alp-have-backbone-disagree-and-commit", "alp-deliver-results"] },
        { id: "m-google", company: "Google", role: "L4 Googleyness & Leadership", interviewOn: "2027-01-12", framework: "google", competencyIds: ["googleyness-ambiguity-clarification", "googleyness-leadership-without-authority", "googleyness-collaboration-respect-inclusion"] },
    ],
};
