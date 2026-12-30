import type { MistakeDraftPayload, PreparationDraft } from "./types";

/** Reads only the closed mistake-composer payload shape; anything else is treated as no recoverable draft. */
export function mistakeDraftPayload(draft: PreparationDraft): MistakeDraftPayload | null {
   if (draft.schema_version !== "in.prep-mistake-draft/1" || !("base_version" in draft.payload)) return null;
   const payload = draft.payload;
   const baseVersion = payload.base_version;
   if (baseVersion !== null && typeof baseVersion !== "number") return null;
   const out: MistakeDraftPayload = { base_version: baseVersion };
   if (payload.title !== undefined) {
      if (typeof payload.title !== "string") return null;
      out.title = payload.title;
   }
   if (payload.detail !== undefined) {
      if (typeof payload.detail !== "string") return null;
      out.detail = payload.detail;
   }
   if (payload.topic_keys !== undefined) {
      if (!Array.isArray(payload.topic_keys) || payload.topic_keys.some((topic) => typeof topic !== "string")) return null;
      out.topic_keys = [...payload.topic_keys];
   }
   if (payload.status !== undefined) {
      if (payload.status !== "active" && payload.status !== "resolved") return null;
      out.status = payload.status;
   }
   if (payload.resource !== undefined) {
      if (payload.resource !== null && (typeof payload.resource !== "object" || payload.resource === null)) return null;
      out.resource = payload.resource as MistakeDraftPayload["resource"];
   }
   if (payload.source_kind !== undefined) {
      if (!["manual", "quiz_attempt", "practice_attempt", "external_coding_problem", "mock_session", "other"].includes(String(payload.source_kind))) return null;
      out.source_kind = payload.source_kind as MistakeDraftPayload["source_kind"];
   }
   return out;
}

/** The create composer's recovery state. An empty title is omitted because the final-write title bound rejects it. */
export function newMistakeDraftPayload(input: { title: string; detail: string; topic_keys: string[]; status: "active" | "resolved"; resource: MistakeDraftPayload["resource"]; source_kind: MistakeDraftPayload["source_kind"]; base_version?: number | null }): MistakeDraftPayload {
   const title = input.title.trim();
   return {
      base_version: input.base_version ?? null,
      ...(title ? { title } : {}),
      detail: input.detail.trim(),
      topic_keys: input.topic_keys,
      status: input.status,
      resource: input.resource ?? null,
      source_kind: input.source_kind,
   };
}
