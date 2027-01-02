/**
 * The seam between the DSA practice pages and their data — the same shape as the preparation
 * repository pattern: screens are written against this interface, tests inject the fixture, and the
 * real client answers the same methods against `/me/prep/preparation/dsa/*`. Every shape is the
 * contract wire shape; a fixture that drifts fails the guard tests, not the browser.
 */

import type { DsaCompanyRead, DsaHint, DsaMode, DsaPathRead, DsaQuestionRead, DsaQueueRead, DsaRevealEvent, DsaRow, DsaStartOut } from "./dsa-types";

export type DsaWriteOptions = {
   idempotencyKey?: string;
};

export type DsaSubmissionInput = {
   language: string;
   solution_text: string;
   execution_result: "unrun" | "passed" | "failed" | "partial";
   runtime?: string;
   memory?: string;
   note?: string;
   /** The exact current version of the composer's external-solution draft when one exists: the server
       consumes that draft in the same transaction as the submission, so a kept attempt never leaves
       its own unsubmitted copy behind. A version that no longer matches is simply not consumed. */
   source_draft_version?: number;
};

export type DsaRowPatch = {
   status?: "active" | "solved" | "abandoned";
   notes?: string;
   needs_revision?: true;
   next_revision_due_at?: string;
   practice_seconds_total?: number;
};

export type DsaRepository = {
   readQueue(options: { lens: string; mode: DsaMode; limit?: number; revisionSlots?: number; selected?: string }): Promise<DsaQueueRead>;
   readPath(pathId: string, mode: DsaMode): Promise<DsaPathRead>;
   readCompany(companyId: string, mode: DsaMode): Promise<DsaCompanyRead>;
   readQuestion(questionId: string, mode: DsaMode): Promise<DsaQuestionRead>;
   startQuestion(questionId: string, options?: DsaWriteOptions & { decision?: "fresh" | "link"; rowId?: string; mockSessionId?: string }): Promise<DsaStartOut>;
   openHint(questionId: string, level: number, options?: DsaWriteOptions): Promise<DsaRevealEvent>;
   openGuidance(questionId: string, options?: DsaWriteOptions): Promise<DsaRevealEvent>;
   revealSolution(questionId: string, options?: DsaWriteOptions): Promise<DsaRevealEvent>;
   patchRow(rowId: string, patch: DsaRowPatch & { version: number }, options?: DsaWriteOptions): Promise<DsaRow>;
   createSubmission(rowId: string, input: DsaSubmissionInput, options?: DsaWriteOptions): Promise<void>;
};

/** A write or read failed; the screens show their unavailable state rather than inventing state. */
export class DsaReadError extends Error {
   readonly unauthenticated: boolean;
   readonly conflict: boolean;
   readonly status: number | null;
   constructor(message: string, options?: { unauthenticated?: boolean; conflict?: boolean; status?: number | null }) {
      super(message);
      this.unauthenticated = options?.unauthenticated === true;
      this.conflict = options?.conflict === true;
      this.status = options?.status ?? null;
   }
}

export type { DsaHint };
