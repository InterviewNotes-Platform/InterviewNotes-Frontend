import "server-only";

import { COLLECTIONS, loadCollectionQuestions } from "@/lib/prep/collections";
import { GENERAL_COMPETENCIES, stemOf } from "./competencies";
import type { Competency, Framework, QuestionOption } from "./types";

const FRAMEWORK_OF: Record<string, Framework> = { amazon: "amazon_lp", google: "google" };

export type BehavioralCatalog = {
   competencies: Competency[];
   questions: QuestionOption[];
   /** False when a company Lesson could not be read: its questions are left out, never replaced by placeholder text. */
   questionsReadable: boolean;
};

/**
 * Competencies from the P7 registry (a group's stable ID is its question-ID stem, spec §3, OB-11; its label the group
 * title) and their questions from the catalog: company collection reads start together, while their results are applied in
 * registry order. The stored snapshot is the exact question text shown (P7 `CatalogQuestion.text`).
 */
export async function behavioralCatalog(load = loadCollectionQuestions): Promise<BehavioralCatalog> {
   const competencies: Competency[] = [...GENERAL_COMPETENCIES];
   const questions: QuestionOption[] = [];
   let questionsReadable = true;
   const pending = [];
   for (const collection of COLLECTIONS) {
      const framework = FRAMEWORK_OF[collection.id];
      if (!framework) continue;
      const competencyOf = new Map<string, string>();
      for (const lesson of collection.lessons) {
         for (const group of collection.groups[lesson.content_id] ?? []) {
            const id = stemOf(group.questions);
            if (!id) continue;
            competencies.push({ framework, id, label: group.title });
            for (const question_id of group.questions) competencyOf.set(`${lesson.content_id}#${question_id}`, id);
         }
      }
      pending.push({ framework, competencyOf, read: load(collection) });
   }
   const reads = await Promise.all(pending.map(({ read }) => read));
   for (const [index, { framework, competencyOf }] of pending.entries()) {
      const read = reads[index];
      if (read.status !== "ok") {
         questionsReadable = false;
         continue;
      }
      for (const q of read.data) {
         const competency_id = competencyOf.get(`${q.content_id}#${q.question_id}`);
         if (competency_id) questions.push({ framework, competency_id, content_id: q.content_id, question_id: q.question_id, snapshot: q.text });
      }
   }
   return { competencies, questions, questionsReadable };
}
