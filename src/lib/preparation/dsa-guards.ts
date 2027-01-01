/**
 * The wire guards of the DSA reads — the same rule as the preparation guards: the server is the
 * contract, but a malformed answer must fail loudly at the seam rather than half-render a page.
 * The guards check shape, never content: any well-formed answer passes, however surprising.
 */

import type { DsaCompanyRead, DsaPathRead, DsaQuestionRead, DsaQueueRead } from "./dsa-types";

const object = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;
const string = (value: unknown): value is string => typeof value === "string";
const array = (value: unknown): value is unknown[] => Array.isArray(value);

const fail = (what: string): never => {
   throw new Error(`dsa read malformed: ${what}`);
};

export function guardDsaQueue(value: unknown): DsaQueueRead {
   if (!object(value) || !array(value.items) || !array(value.completion_counts)) return fail("queue");
   for (const item of value.items) {
      if (!object(item) || !string(item.question_id) || !string(item.title) || !string(item.reason)) return fail("queue item");
   }
   for (const count of value.completion_counts) {
      if (!object(count) || !string(count.lens_id) || typeof count.solved !== "number" || typeof count.total !== "number") return fail("completion count");
   }
   return value as unknown as DsaQueueRead;
}

const guardBankQuestion = (question: unknown): void => {
   if (!object(question) || !string(question.id) || !string(question.title) || !string(question.external_url) || !string(question.difficulty)) fail("bank question");
};

export function guardDsaPath(value: unknown): DsaPathRead {
   if (!object(value) || !string(value.id) || !array(value.questions)) return fail("path");
   value.questions.forEach(guardBankQuestion);
   return value as unknown as DsaPathRead;
}

export function guardDsaCompany(value: unknown): DsaCompanyRead {
   if (!object(value) || !string(value.id) || !string(value.display_name) || !array(value.lanes)) return fail("company");
   for (const lane of value.lanes) {
      if (!object(lane) || !array(lane.questions)) return fail("company lane");
      lane.questions.forEach(guardBankQuestion);
   }
   return value as unknown as DsaCompanyRead;
}

export function guardDsaQuestion(value: unknown): DsaQuestionRead {
   if (!object(value) || !object(value.question) || !array(value.submissions)) return fail("question read");
   guardBankQuestion(value.question);
   if (value.content !== null && !object(value.content)) return fail("question content");
   return value as unknown as DsaQuestionRead;
}
