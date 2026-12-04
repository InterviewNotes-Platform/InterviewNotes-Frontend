/**
 * Wire shapes of the Behavioral V2 Level 1 API (specs `behavioral-v2/spec.md` §2 and §6; column names as in the backend
 * candidate schema). §6 sketches paths only, so the response bodies here are this client's assumption: snake_case rows
 * as stored, without `user_id`. The story row is the P7 `prep_story` row unchanged (`Story` from `@/lib/prep/types`).
 */
import type { Story } from "@/lib/prep/types";

export const EXPERIENCE_KINDS = ["role", "project", "incident", "initiative", "learning"] as const;
export const CLAIM_KINDS = ["responsibility", "action", "result", "metric", "scope", "lesson"] as const;
export const CLAIM_STATUSES = ["suggested", "confirmed", "rejected"] as const;
export const PROVENANCES = ["manual", "ai_capture", "resume_import", "debrief", "check_in"] as const;
export const SENSITIVITIES = ["normal", "confidential"] as const;
export const FRAMEWORKS = ["amazon_lp", "google", "general"] as const;

export type ExperienceKind = (typeof EXPERIENCE_KINDS)[number];
export type ClaimKind = (typeof CLAIM_KINDS)[number];
export type ClaimStatus = (typeof CLAIM_STATUSES)[number];
export type Provenance = (typeof PROVENANCES)[number];
export type Sensitivity = (typeof SENSITIVITIES)[number];
export type Framework = (typeof FRAMEWORKS)[number];

export type Experience = {
   id: string;
   kind: ExperienceKind;
   title: string;
   /** The user's own text; never inferred (BV2-I4). */
   organization: string;
   /** `YYYY-MM`. */
   started_on: string;
   ended_on: string | null;
   summary: string;
   status: "active" | "archived";
   version: number;
   created_at: string;
   updated_at: string;
};

/** The unit of fact. Only `manual` may be created `confirmed`; `confirmed_at` is set exactly when `status` is `confirmed`. */
export type Claim = {
   id: string;
   experience_id: string;
   kind: ClaimKind;
   text: string;
   status: ClaimStatus;
   provenance: Provenance;
   sensitivity: Sensitivity;
   source_excerpt: string | null;
   confirmed_at: string | null;
   ai_usage_event_id: string | null;
   version: number;
   created_at: string;
   updated_at: string;
};

export type StoryExperience = { story_id: string; experience_id: string };
/** `claim_version` is the claim version the story was last reviewed against; an older pin makes the story stale. */
export type StoryClaim = { story_id: string; claim_id: string; claim_version: number; position: number };
export type CompetencyMapping = {
   story_id: string;
   framework: Framework;
   competency_id: string;
   strength: "primary" | "supporting";
   origin: "user" | "suggested";
   accepted: boolean;
};
export type StoryQuestion = { story_id: string; content_id: string; question_id: string; question_snapshot: string };

/** `GET /me/prep/graph`. */
export type Graph = {
   experiences: Experience[];
   claims: Claim[];
   stories: Story[];
   story_experiences: StoryExperience[];
   story_claims: StoryClaim[];
   mappings: CompetencyMapping[];
   story_questions: StoryQuestion[];
};

export type ExperienceCreate = {
   kind: ExperienceKind;
   title: string;
   organization?: string;
   started_on: string;
   ended_on?: string | null;
   summary?: string;
};
/** `PATCH /me/prep/experiences/{id}`: optimistic concurrency by `expected_version` (WS4 answer Q3); DELETE takes none. */
export type ExperienceUpdate = Partial<ExperienceCreate> & { expected_version: number; status?: "active" | "archived" };

/**
 * `POST /me/prep/experiences/{id}/claims` (§6): manual capture, `provenance = manual`, saved `confirmed` unless
 * `confirm: false` (a fact the user wants to review first). AI suggestions (`ai_usage_event_id`) arrive with L1-T6.
 */
export type ClaimCreate = {
   kind: ClaimKind;
   text: string;
   sensitivity?: Sensitivity;
   source_excerpt?: string | null;
   confirm?: boolean;
};

/** `POST /me/prep/claims/{id}/decision` on a `suggested` claim only; the only path that confirms a suggestion. */
export type ClaimDecision = { decision: "confirm" | "reject"; expected_version: number; text?: string; kind?: ClaimKind };

/** `POST /me/prep/claims/{id}/correct` on a confirmed fact: writes a revision and bumps `version`. */
export type ClaimCorrection = { expected_version: number; text?: string; kind?: ClaimKind };

/** `PUT /me/prep/stories/{id}/graph`: replaces the story's experience and fact links (field names: contract question). */
export type StoryGraphInput = { experience_ids: string[]; claim_ids: string[] };

/** `POST /me/prep/stories/{id}/mappings`: a mapping the owner makes, accepted at once. */
export type MappingCreate = Pick<CompetencyMapping, "framework" | "competency_id" | "strength">;

/** `POST /me/prep/stories/{id}/questions`. */
export type QuestionCreate = Omit<StoryQuestion, "story_id">;

/** A competency the UI can map to. IDs are stable kebab-case (spec §3); labels may be reworded. */
export type Competency = { framework: Framework; id: string; label: string };

/** A catalog question a story can be prepared for: P7 identity plus the snapshot to store. */
export type QuestionOption = { framework: Framework; competency_id: string; content_id: string; question_id: string; snapshot: string };
