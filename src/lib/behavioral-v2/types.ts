/**
 * Behavioral V2 Level 1 shapes (specs `behavioral-v2/spec.md` §2 and §6). `GraphOut` is the `GET /me/prep/graph` body as
 * the backend sends it (WS4 sample, backend 1fa80b3); `Graph` is the flat working model the UI derives from, built from
 * `GraphOut` joined with the P7 `prep_story` rows (`Story` from `@/lib/prep/types`) that the story editor needs.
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
   /** ISO 8601; the backend may send it with or without an offset. */
   confirmed_at: string | null;
   version: number;
   /** The user's own words an `ai_capture` fact was drawn from; null for manual facts. Absent before backend `3f5fdc7`. */
   source_excerpt?: string | null;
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

export type GraphOutStory = {
   story_id: string;
   title: string;
   experience_ids: string[];
   /** Claim ID → the claim version the story was last reviewed against, in link order. */
   claim_pins: Record<string, number>;
   stale: boolean;
   grounded: boolean;
   mappings: Omit<CompetencyMapping, "story_id">[];
   questions: Omit<StoryQuestion, "story_id">[];
};
export type CoverageOut = { framework: Framework; competency_id: string; status: "covered" | "thin" | "gap"; story_ids: string[] };

/** `GET /me/prep/graph`, as sent. */
export type GraphOut = { experiences: (Experience & { claims: Claim[] })[]; stories: GraphOutStory[]; coverage: CoverageOut[] };

/** The working model: `GraphOut` flattened, with each story's P7 row. */
export type Graph = {
   experiences: Experience[];
   claims: Claim[];
   stories: Story[];
   story_experiences: StoryExperience[];
   story_claims: StoryClaim[];
   mappings: CompetencyMapping[];
   story_questions: StoryQuestion[];
   /** What the backend computed, when the graph came from `GET /graph`. It is the authority over the UI's derivation. */
   server?: { stories: Record<string, { stale: boolean; grounded: boolean }>; coverage: CoverageOut[] };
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
 * `POST /me/prep/experiences/{id}/claims` (§6): manual capture (default) is saved `confirmed` unless `confirm: false`.
 * `ai_capture` posts a kept `/ai/capture` suggestion verbatim with its `source_excerpt`; it is always saved `suggested`
 * (`confirm: true` is 422) and only `/decision` confirms it. A manual fact with an excerpt is 422.
 */
export type ClaimCreate = {
   kind: ClaimKind;
   text: string;
   provenance?: "manual" | "ai_capture";
   sensitivity?: Sensitivity;
   source_excerpt?: string | null;
   confirm?: boolean;
};

/** `POST /me/prep/claims/{id}/decision` on a `suggested` claim only; the only path that confirms a suggestion. */
export type ClaimDecision = { decision: "confirm" | "reject"; expected_version: number; text?: string };

/** `POST /me/prep/claims/{id}/correct` on a confirmed fact: writes a revision and bumps `version`. */
export type ClaimCorrection = { expected_version: number; text: string };

/** `PUT /me/prep/stories/{id}/graph`: replaces the story's experience and fact links (field names: contract question). */
export type StoryGraphInput = { experience_ids: string[]; claim_ids: string[] };

/** `POST /me/prep/stories/{id}/mappings`: a mapping the owner makes, accepted at once. */
/**
 * `origin: "user"` (default, `strength` required) saves the mapping accepted. `origin: "suggested"` saves it
 * `accepted: false`, counted only after `/accept`, and leaves an existing mapping unchanged.
 */
export type MappingCreate = Pick<CompetencyMapping, "framework" | "competency_id"> & {
   strength?: CompetencyMapping["strength"];
   origin?: "user" | "suggested";
};

/** `POST /me/prep/stories/{id}/questions`. */
export type QuestionCreate = Omit<StoryQuestion, "story_id">;

/** A competency the UI can map to. IDs are stable kebab-case (spec §3); labels may be reworded. */
export type Competency = { framework: Framework; id: string; label: string };

/** A catalog question a story can be prepared for: P7 identity plus the snapshot to store. */
export type QuestionOption = { framework: Framework; competency_id: string; content_id: string; question_id: string; snapshot: string };
