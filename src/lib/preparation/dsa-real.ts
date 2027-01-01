/**
 * The real DSA client: the seam's production answer, reading and writing
 * `/me/prep/preparation/dsa/*` with the signed-in learner's token, the same construction as the
 * preparation client. Idempotency keys are generated per write call unless the caller supplies
 * one, so a retried action the server already recorded replays rather than doubles.
 */

import { guardDsaCompany, guardDsaPath, guardDsaQuestion, guardDsaQueue } from "./dsa-guards";
import { DsaReadError, type DsaRepository, type DsaRowPatch, type DsaSubmissionInput, type DsaWriteOptions } from "./dsa-repository";

export interface DsaClientConfig {
   baseUrl: string;
   getAccessToken: () => Promise<string | null>;
   fetch?: typeof fetch;
   timeoutMs?: number;
}

// One dashed-stripped uuid is 32 hex characters, inside the backend write-key rule
// `^[A-Za-z0-9_-]{16,64}$` — the doubled form ran 72 characters and every write was rejected.
const key = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID().replaceAll("-", "") : `${Date.now()}${Math.random()}`.replaceAll(".", ""));

export function createDsaClient(config: DsaClientConfig): DsaRepository {
   const fetcher = config.fetch ?? fetch;

   async function call<T>(method: string, path: string, body?: unknown, idempotencyKey?: string): Promise<T> {
      const token = await config.getAccessToken();
      if (!token) throw new DsaReadError("not signed in", { unauthenticated: true });
      const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
      if (body !== undefined) headers["Content-Type"] = "application/json";
      if (idempotencyKey) headers["Idempotency-Key"] = idempotencyKey;
      let response: Response;
      try {
         response = await fetcher(`${config.baseUrl}${path}`, {
            method,
            headers,
            body: body === undefined ? undefined : JSON.stringify(body),
         });
      } catch {
         throw new DsaReadError("the request did not reach the server");
      }
      if (response.status === 401) throw new DsaReadError("not signed in", { unauthenticated: true, status: 401 });
      if (response.status === 409) throw new DsaReadError("stale version", { conflict: true, status: 409 });
      if (!response.ok) throw new DsaReadError(`the server answered ${response.status}`, { status: response.status });
      if (response.status === 204) return undefined as T;
      return (await response.json()) as T;
   }

   const prep = "/me/prep/preparation";

   return {
      readQueue: ({ lens, mode, limit, revisionSlots, selected }) => {
         const params = new URLSearchParams({ lens, mode });
         if (limit !== undefined) params.set("limit", String(limit));
         if (revisionSlots !== undefined) params.set("revision_slots", String(revisionSlots));
         if (selected) params.set("selected", selected);
         return call("GET", `${prep}/dsa/queue?${params}`).then(guardDsaQueue);
      },
      readPath: (pathId, mode) => call("GET", `${prep}/dsa/paths/${encodeURIComponent(pathId)}?mode=${mode}`).then(guardDsaPath),
      readCompany: (companyId, mode) => call("GET", `${prep}/dsa/company/${encodeURIComponent(companyId)}?mode=${mode}`).then(guardDsaCompany),
      readQuestion: (questionId, mode) => call("GET", `${prep}/dsa/questions/${encodeURIComponent(questionId)}?mode=${mode}`).then(guardDsaQuestion),
      startQuestion: (questionId, options) =>
         call(
            "POST",
            `${prep}/dsa/questions/${encodeURIComponent(questionId)}/start`,
            {
               ...(options?.decision ? { decision: options.decision, row_id: options.rowId ?? null } : {}),
               // The mock-round activation (contract amendment §4): the link rides the same canonical start
               // transaction, so the row outcome and the round's activation are never two separate writes.
               ...(options?.mockSessionId ? { preparation_mock_session_id: options.mockSessionId } : {}),
            },
            options?.idempotencyKey ?? key()
         ),
      openHint: (questionId, level, options) =>
         call("POST", `${prep}/dsa/questions/${encodeURIComponent(questionId)}/hints/${level}/open`, undefined, options?.idempotencyKey ?? key()),
      openGuidance: (questionId, options) =>
         call("POST", `${prep}/dsa/questions/${encodeURIComponent(questionId)}/guidance/open`, undefined, options?.idempotencyKey ?? key()),
      revealSolution: (questionId, options) =>
         call("POST", `${prep}/dsa/questions/${encodeURIComponent(questionId)}/reveal`, undefined, options?.idempotencyKey ?? key()),
      patchRow: (rowId, patch: DsaRowPatch & { version: number }) =>
         call("PATCH", `${prep}/external-coding/problems/${encodeURIComponent(rowId)}`, patch),
      createSubmission: async (rowId, input: DsaSubmissionInput, options?: DsaWriteOptions) => {
         await call(
            "POST",
            `${prep}/external-coding/problems/${encodeURIComponent(rowId)}/submissions`,
            input,
            options?.idempotencyKey ?? key()
         );
      },
   };
}
