/**
 * The wire types of the `lesson-quiz-api/0` transport (backend `app/services/learner_quiz_schemas.py`,
 * contract `content-library/quizzes/lesson-quiz-backend-architecture-v0.md`). Learner-safe shapes only:
 * correct keys, feedback and explanations appear exclusively in the post-submission, reveal and
 * completion-review payloads the backend contract permits. Field names are the wire names.
 */

export type QuizChoiceId = string;
export type QuizQuestionId = string;

export interface QuizCandidateOut {
   id: QuizChoiceId;
   text: string;
}

export interface QuizPublicQuestionOut {
   question_id: QuizQuestionId;
   placement: Record<string, string>;
   stem: string;
   type: "single_choice";
   candidate_answers: QuizCandidateOut[];
}

export interface QuizAttemptSummaryOut {
   attempt_id: string;
   state: "in_progress" | "completed" | "abandoned";
   final_question_count: number;
   submitted_final_question_count: number;
   resolved_final_question_count: number;
   correct_final_question_count: number;
   started_at: string;
   completed_at: string | null;
   abandoned_at: string | null;
}

export interface QuizProgressOut {
   active_attempt: QuizAttemptSummaryOut | null;
   active_attempt_artifact_is_current: boolean | null;
   latest_completed_attempt: QuizAttemptSummaryOut | null;
   lesson_completed: boolean;
}

export interface QuizShellOut {
   contract_version: "lesson-quiz-api/0";
   quiz_id: string;
   lesson_id: string;
   title: string;
   questions: QuizPublicQuestionOut[];
   final_question_count: number;
   section_check_count: number;
   quiz_retry_available: boolean;
   progress: QuizProgressOut | null;
}

export interface QuizStartAttemptOut {
   contract_version: "lesson-quiz-api/0";
   created: boolean;
   quiz_retry_available: boolean;
   attempt: QuizAttemptSummaryOut;
}

export interface QuizEvaluationOut {
   question_id: QuizQuestionId;
   choice_ids: QuizChoiceId[];
   correct: boolean;
   feedback_by_answer: Record<QuizChoiceId, string>;
   explanation: string | null;
}

export interface QuizQuestionStateOut {
   question_id: QuizQuestionId;
   submission_count: number;
   latest_choice_ids: QuizChoiceId[];
   latest_correct: boolean | null;
   first_submission_correct: boolean | null;
   answer_revealed: boolean;
   resolved: boolean;
}

export interface QuizAnswerRecordOut {
   question_id: QuizQuestionId;
   submission_index: number;
   choice_ids: QuizChoiceId[];
   correct: boolean;
   feedback_by_answer: Record<QuizChoiceId, string>;
   explanation: string | null;
   submitted_at: string;
}

export interface QuizRevealRecordOut {
   question_id: QuizQuestionId;
   correct_choice_ids: QuizChoiceId[];
   feedback_by_answer: Record<QuizChoiceId, string>;
   explanation: string | null;
   revealed_at: string | null;
}

export interface QuizAttemptDetailOut {
   contract_version: "lesson-quiz-api/0";
   quiz_retry_available: boolean;
   attempt: QuizAttemptSummaryOut;
   questions: QuizPublicQuestionOut[];
   question_states: QuizQuestionStateOut[];
   answers: QuizAnswerRecordOut[];
   reveals: QuizRevealRecordOut[];
   reviews: QuizRevealRecordOut[] | null;
}

export interface QuizSubmitAnswerOut {
   contract_version: "lesson-quiz-api/0";
   quiz_retry_available: boolean;
   attempt: QuizAttemptSummaryOut;
   evaluation: QuizEvaluationOut;
   lesson_completed: boolean;
}

export interface QuizAttemptRevealOut {
   contract_version: "lesson-quiz-api/0";
   quiz_retry_available: boolean;
   attempt: QuizAttemptSummaryOut;
   reveal: QuizRevealRecordOut;
   lesson_completed: boolean;
}

export interface QuizAbandonAttemptOut {
   contract_version: "lesson-quiz-api/0";
   attempt: QuizAttemptSummaryOut;
}

export interface QuizStatelessEvaluationOut {
   contract_version: "lesson-quiz-api/0";
   evaluation: QuizEvaluationOut;
   progress_recorded: false;
}

export interface QuizStatelessRevealOut {
   contract_version: "lesson-quiz-api/0";
   reveal: {
      question_id: QuizQuestionId;
      correct_choice_ids: QuizChoiceId[];
      feedback_by_answer: Record<QuizChoiceId, string>;
      explanation: string | null;
   };
   progress_recorded: false;
}
