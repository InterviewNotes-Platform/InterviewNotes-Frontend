import { createClient } from "@/lib/supabase/client";
import type { ArchGraph, ArchLayout } from "@/lib/practice-workspace/types";
import { isMemoryDiagramAttempt, isMemoryDiagramAttemptDetail, isMemoryDiagramAttemptList, isMemoryDiagramComparison, isMemoryDiagramGraphSave, isMemoryDiagramReference } from "./guards";
import type { MemoryDiagramAttempt, MemoryDiagramAttemptDetail, MemoryDiagramAttemptList, MemoryDiagramComparison, MemoryDiagramGraphSave, MemoryDiagramReference } from "./types";

export const MEMORY_DIAGRAM_TIMEOUT_MS = 60_000;
export const IDEMPOTENCY_KEY_PATTERN = /^[A-Za-z0-9_-]{16,64}$/;

/** A fresh `Idempotency-Key` (16 to 64 characters of the contract alphabet). */
export function newIdempotencyKey(): string {
   const key = globalThis.crypto.randomUUID();
   if (!IDEMPOTENCY_KEY_PATTERN.test(key)) throw new Error("unusable idempotency key");
   return key;
}

export type MemoryDiagramFailure = {
   status: "failed";
   httpStatus: number;
   code: string | null;
   attemptId?: string;
   currentVersion?: number;
   reasons?: { rule: string; elementId?: string }[];
   fields?: { field: string; reason: string }[];
};

export type MemoryDiagramResult<T> =
   | { status: "ok"; data: T }
   | { status: "unauthenticated" }
   | { status: "notFound" }
   | { status: "disabled" }
   | MemoryDiagramFailure
   | { status: "unavailable"; cause: "transport" | "timeout" | "upstream" | "malformed" | "aborted" };

export interface MemoryDiagramClientConfig {
   baseUrl: string;
   getAccessToken: () => Promise<string | null>;
   fetch?: typeof fetch;
   timeoutMs?: number;
}

export interface MemoryDiagramClient {
   listAttempts(options?: { limit?: number; offset?: number; signal?: AbortSignal }): Promise<MemoryDiagramResult<MemoryDiagramAttemptList>>;
   createAttempt(body: { content_id: string; interaction_id: string }, key: string, options?: { signal?: AbortSignal }): Promise<MemoryDiagramResult<MemoryDiagramAttempt>>;
   getAttempt(attemptId: string, options?: { signal?: AbortSignal }): Promise<MemoryDiagramResult<MemoryDiagramAttemptDetail>>;
   putGraph(attemptId: string, body: { version: number; graph: ArchGraph; layout: ArchLayout }, options?: { signal?: AbortSignal }): Promise<MemoryDiagramResult<MemoryDiagramGraphSave>>;
   completeAttempt(attemptId: string, body: { version: number }, options?: { signal?: AbortSignal }): Promise<MemoryDiagramResult<MemoryDiagramAttempt>>;
   abandonAttempt(attemptId: string, body: { version: number }, options?: { signal?: AbortSignal }): Promise<MemoryDiagramResult<MemoryDiagramAttempt>>;
   getReference(attemptId: string, options?: { signal?: AbortSignal }): Promise<MemoryDiagramResult<MemoryDiagramReference>>;
   getComparison(attemptId: string, options?: { signal?: AbortSignal }): Promise<MemoryDiagramResult<MemoryDiagramComparison>>;
   deleteAttempt(attemptId: string, options?: { signal?: AbortSignal }): Promise<MemoryDiagramResult<void>>;
}

type Reader<T> = (response: Response) => Promise<{ value: T } | null>;

function guarded<T>(guard: (body: unknown) => body is T): Reader<T> {
   return async (response) => {
      try {
         const body: unknown = await response.json();
         return guard(body) ? { value: body } : null;
      } catch {
         return null;
      }
   };
}

const noBody: Reader<void> = async () => ({ value: undefined });

function query(params: Record<string, string | number | undefined>): string {
   const search = new URLSearchParams();
   for (const [name, value] of Object.entries(params)) if (value !== undefined) search.set(name, String(value));
   const text = search.toString();
   return text ? `?${text}` : "";
}

function reasons(value: unknown): { rule: string; elementId?: string }[] | undefined {
   if (!Array.isArray(value)) return undefined;
   const rows = value.flatMap((row) => {
      if (typeof row !== "object" || row === null || Array.isArray(row)) return [];
      const record = row as Record<string, unknown>;
      if (typeof record.rule !== "string") return [];
      const elementId = typeof record.element_id === "string" ? record.element_id : typeof record.elementId === "string" ? record.elementId : undefined;
      return [{ rule: record.rule, ...(elementId ? { elementId } : {}) }];
   });
   return rows.length === value.length ? rows : undefined;
}

async function failure(response: Response): Promise<MemoryDiagramResult<never>> {
   let body: unknown = null;
   try {
      body = await response.json();
   } catch {
      body = null;
   }
   const record = typeof body === "object" && body !== null && !Array.isArray(body) ? (body as Record<string, unknown>) : null;
   const code = typeof record?.code === "string" ? record.code : null;
   if (code === "preparation_feature_disabled" && response.status === 403) return { status: "disabled" };
   if (code === "not_found" && response.status === 404) return { status: "notFound" };
   if (!record || !code) return { status: "unavailable", cause: response.status >= 500 ? "upstream" : "malformed" };
   const fields = Array.isArray(record.fields)
      ? record.fields.flatMap((row) => {
           if (typeof row !== "object" || row === null || Array.isArray(row)) return [];
           const field = row as Record<string, unknown>;
           return typeof field.field === "string" && typeof field.reason === "string" ? [{ field: field.field, reason: field.reason }] : [];
        })
      : undefined;
   return {
      status: "failed",
      httpStatus: response.status,
      code,
      ...(typeof record.attempt_id === "string" ? { attemptId: record.attempt_id } : {}),
      ...(typeof record.current_version === "number" ? { currentVersion: record.current_version } : {}),
      ...(reasons(record.reasons) ? { reasons: reasons(record.reasons) } : {}),
      ...(fields ? { fields } : {}),
   };
}

/** A typed client for the owner-scoped `/me/prep/preparation/memory-diagrams` routes. */
export function createMemoryDiagramClient(config: MemoryDiagramClientConfig): MemoryDiagramClient {
   const base = config.baseUrl.replace(/\/+$/, "");
   const doFetch = config.fetch ?? ((...args: Parameters<typeof fetch>) => fetch(...args));
   const timeoutMs = config.timeoutMs ?? MEMORY_DIAGRAM_TIMEOUT_MS;

   async function call<T>(
      method: "GET" | "POST" | "PUT" | "DELETE",
      path: string,
      read: Reader<T>,
      options: { body?: unknown; key?: string; signal?: AbortSignal; query?: Record<string, string | number | undefined> } = {},
   ): Promise<MemoryDiagramResult<T>> {
      if (options.signal?.aborted) return { status: "unavailable", cause: "aborted" };
      const token = await config.getAccessToken().catch(() => null);
      if (options.signal?.aborted) return { status: "unavailable", cause: "aborted" };
      if (!token) return { status: "unauthenticated" };
      const controller = new AbortController();
      let timedOut = false;
      const timer = setTimeout(() => {
         timedOut = true;
         controller.abort();
      }, timeoutMs);
      const onAbort = () => controller.abort();
      options.signal?.addEventListener("abort", onAbort, { once: true });
      try {
         const response = await doFetch(`${base}/me/prep/preparation${path}${query(options.query ?? {})}`, {
            method,
            headers: {
               Authorization: `Bearer ${token}`,
               Accept: "application/json",
               ...(options.body === undefined ? {} : { "Content-Type": "application/json" }),
               ...(options.key === undefined ? {} : { "Idempotency-Key": options.key }),
            },
            body: options.body === undefined ? undefined : JSON.stringify(options.body),
            cache: "no-store",
            credentials: "omit",
            signal: controller.signal,
         });
         if (options.signal?.aborted) return { status: "unavailable", cause: "aborted" };
         if (response.status === 401) return { status: "unauthenticated" };
         if (!response.ok) return failure(response);
         const answer = await read(response);
         return answer ? { status: "ok", data: answer.value } : { status: "unavailable", cause: "malformed" };
      } catch {
         return { status: "unavailable", cause: options.signal?.aborted ? "aborted" : timedOut ? "timeout" : "transport" };
      } finally {
         clearTimeout(timer);
         options.signal?.removeEventListener("abort", onAbort);
      }
   }

   const id = (attemptId: string) => encodeURIComponent(attemptId);
   return {
      listAttempts: (options = {}) => call("GET", "/memory-diagrams", guarded(isMemoryDiagramAttemptList), { signal: options.signal, query: { limit: options.limit ?? 100, offset: options.offset ?? 0 } }),
      createAttempt: (body, key, options = {}) => call("POST", "/memory-diagrams", guarded(isMemoryDiagramAttempt), { body, key, signal: options.signal }),
      getAttempt: (attemptId, options = {}) => call("GET", `/memory-diagrams/${id(attemptId)}`, guarded(isMemoryDiagramAttemptDetail), { signal: options.signal }),
      putGraph: (attemptId, body, options = {}) => call("PUT", `/memory-diagrams/${id(attemptId)}/graph`, guarded(isMemoryDiagramGraphSave), { body, signal: options.signal }),
      completeAttempt: (attemptId, body, options = {}) => call("POST", `/memory-diagrams/${id(attemptId)}/complete`, guarded(isMemoryDiagramAttempt), { body, signal: options.signal }),
      abandonAttempt: (attemptId, body, options = {}) => call("POST", `/memory-diagrams/${id(attemptId)}/abandon`, guarded(isMemoryDiagramAttempt), { body, signal: options.signal }),
      getReference: (attemptId, options = {}) => call("GET", `/memory-diagrams/${id(attemptId)}/reference`, guarded(isMemoryDiagramReference), { signal: options.signal }),
      getComparison: (attemptId, options = {}) => call("GET", `/memory-diagrams/${id(attemptId)}/comparison`, guarded(isMemoryDiagramComparison), { signal: options.signal }),
      deleteAttempt: (attemptId, options = {}) => call("DELETE", `/memory-diagrams/${id(attemptId)}`, noBody, { signal: options.signal }),
   };
}

async function sessionToken(): Promise<string | null> {
   const { data } = await createClient().auth.getSession();
   return data.session?.access_token ?? null;
}

let shared: MemoryDiagramClient | null | undefined;

/** The shared real browser client; absent when the build carries no public API URL. */
export function memoryDiagramClient(): MemoryDiagramClient | null {
   if (shared === undefined) {
      const apiUrl = process.env.NEXT_PUBLIC_API_URL?.trim() ?? "";
      shared = apiUrl ? createMemoryDiagramClient({ baseUrl: apiUrl, getAccessToken: sessionToken }) : null;
   }
   return shared;
}
