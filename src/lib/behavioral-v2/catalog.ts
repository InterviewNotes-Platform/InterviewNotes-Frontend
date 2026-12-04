import "server-only";

import { COLLECTIONS } from "@/lib/prep/collections";
import { GENERAL_COMPETENCIES, stemOf } from "./competencies";
import type { Competency, Framework, QuestionOption } from "./types";

const FRAMEWORK_OF: Record<string, Framework> = { amazon: "amazon_lp", google: "google" };

/**
 * Competencies and catalog questions from the P7 registry: a group's stable ID is its question-ID stem (spec §3, OB-11),
 * its label the group title. The question snapshot is a placeholder naming the group and position until the catalog text
 * is read here (contract question Q10); the identity `(content_id, question_id)` is the real P7 one.
 */
export function behavioralCatalog(): { competencies: Competency[]; questions: QuestionOption[] } {
   const competencies: Competency[] = [...GENERAL_COMPETENCIES];
   const questions: QuestionOption[] = [];
   for (const collection of COLLECTIONS) {
      const framework = FRAMEWORK_OF[collection.id];
      if (!framework) continue;
      for (const lesson of collection.lessons) {
         for (const group of collection.groups[lesson.content_id] ?? []) {
            const id = stemOf(group.questions);
            if (!id) continue;
            competencies.push({ framework, id, label: group.title });
            group.questions.forEach((question_id, i) =>
               questions.push({ framework, competency_id: id, content_id: lesson.content_id, question_id, snapshot: `${group.title}: question ${i + 1}` }),
            );
         }
      }
   }
   return { competencies, questions };
}
