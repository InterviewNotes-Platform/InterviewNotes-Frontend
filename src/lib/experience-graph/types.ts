/**
 * Prototype-only shape of the Behavioral V2 Experience Graph (specs `behavioral-v2/spec.md`). One owner-scoped graph:
 * experiences hold the user's factual claims; stories are built from confirmed claims; mappings link stories to
 * competencies and to stable P7 question identities. Inside (promotion evidence) and Outside (interview readiness) are
 * lenses over the same records, not separate stores. Nothing is sent anywhere; the lab saves its synthetic graph in
 * this browser only (`storage.ts`).
 */

export type ExperienceKind = "role" | "project" | "incident" | "initiative" | "learning";

/** Where a claim's words came from. Only `manual` text is user-authored; every other source starts as a suggestion. */
export type Provenance = "manual" | "ai_capture" | "resume_import" | "debrief" | "check_in";

/** A suggested claim is never counted as a fact until the user confirms it (edited or as-is). */
export type ClaimStatus = "suggested" | "confirmed" | "rejected";

export type ClaimKind = "responsibility" | "action" | "result" | "metric" | "scope" | "lesson";

export interface Claim {
    id: string;
    experienceId: string;
    kind: ClaimKind;
    text: string;
    status: ClaimStatus;
    /** Bumped by each correction of a confirmed fact; absent means 1. */
    version?: number;
    provenance: Provenance;
    /** `confidential` facts carry a warning wherever they are shown; absent means `normal`. */
    sensitivity?: "normal" | "confidential";
    /** The user's own words a suggestion was drawn from, shown beside it for confirmation. */
    sourceExcerpt?: string;
}

export interface Experience {
    id: string;
    kind: ExperienceKind;
    title: string;
    /** User-entered organization text; the product never infers or fills an employer. */
    organization: string;
    /** `YYYY-MM`. */
    startedOn: string;
    endedOn: string | null;
    summary: string;
}

export type Framework = "amazon_lp" | "google" | "general";

export interface Competency {
    id: string;
    framework: Framework;
    label: string;
}

export interface Story {
    id: string;
    title: string;
    /** A story may draw on more than one experience, and one experience may feed many stories. */
    experienceIds: string[];
    claimIds: string[];
    /** The fact versions the story was last reviewed against; absent means 1. */
    claimVersions?: Record<string, number>;
    situation: string;
    action: string;
    result: string;
    lastRehearsedOn: string | null;
    /** Set when the story is an existing P7 Story Bank row: Level 1 links it into the graph and never rewrites it. */
    p7?: { answers: number };
}

export interface StoryMapping {
    storyId: string;
    competencyId: string;
    strength: "primary" | "supporting";
    /** AI-proposed mappings stay out of coverage until the user accepts them. */
    accepted: boolean;
}

/** A P7 catalog question reference: the stable authored identity `(content_id, question_id)`. */
export interface QuestionRef {
    contentId: string;
    questionId: string;
    prompt: string;
    competencyId: string;
}

/** Inside lens: a user-entered promotion criterion (never fetched from an employer system). */
export interface LadderCriterion {
    id: string;
    label: string;
    claimIds: string[];
}

export interface MissionTarget {
    id: string;
    company: string;
    role: string;
    interviewOn: string;
    framework: Framework;
    competencyIds: string[];
}

export interface ExperienceGraph {
    experiences: Experience[];
    claims: Claim[];
    stories: Story[];
    competencies: Competency[];
    mappings: StoryMapping[];
    questions: QuestionRef[];
    ladder: LadderCriterion[];
    missions: MissionTarget[];
}
