/**
 * Wire shapes of the Behavioral V2 Level 1 API (specs `behavioral-v2/spec.md` §2 and §6; column names as in the backend
 * candidate schema). §6 sketches paths only, so the response bodies here are this client's assumption: snake_case rows
 * as stored, without `user_id`. The story row is the P7 `prep_story` row unchanged (`Story` from `@/lib/prep/types`).
 */
import type { FrameworkInput, PrepFields, Story } from "@/lib/prep/types";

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
export type ExperienceUpdate = Partial<ExperienceCreate> & { version: number; status?: "active" | "archived" };

/** A manual claim is created confirmed; a suggestion (from a client-held AI or capture result) is created suggested. */
export type ClaimCreate = {
   kind: ClaimKind;
   text: string;
   provenance: Provenance;
   sensitivity?: Sensitivity;
   source_excerpt?: string | null;
   ai_usage_event_id?: string | null;
};

/** The only path that sets `confirmed` (§6). `text` and `kind` are the user's edit, when they edited before confirming. */
export type ClaimDecision = { decision: "confirm" | "reject"; version: number; text?: string; kind?: ClaimKind };

/** A V2 story is a P7 story: the same create/update shapes. */
export type StoryV2Create = { title: string; framework: FrameworkInput; notes?: string; year?: number | null; fields?: PrepFields; tags?: string[] };
export type StoryV2Update = Partial<StoryV2Create> & { version: number };

export type MappingInput = Omit<CompetencyMapping, "story_id">;

/** The `behavioral_v2` section of the P7 export document (privacy-export-delete §4). */
export type BehavioralExport = Graph;

export type DeleteAllResult = { deleted: Record<string, number | boolean> };

/** A competency the UI can map to. IDs are stable kebab-case (spec §3); labels may be reworded. */
export type Competency = { framework: Framework; id: string; label: string };

/** A catalog question a story can be prepared for: P7 identity plus the snapshot to store. */
export type QuestionOption = { framework: Framework; competency_id: string; content_id: string; question_id: string; snapshot: string };
