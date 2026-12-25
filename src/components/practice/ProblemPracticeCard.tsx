"use client";

import { PracticeCard, type PracticeCardProps } from "@/components/practice-workspace/PracticeCard";
import { usePracticeCardsState } from "@/components/practice/CardPracticeEntry";

/**
 * The reader-side adapter for the practice card: the outline's one batched active-attempt read lives in reader land,
 * and the card itself is practice-workspace land, which imports nothing of the reader. This client component is the
 * one place they meet — it reads the shared state and hands the card this Problem's answer as plain data.
 */
export function ProblemPracticeCard(props: Omit<PracticeCardProps, "sharedActive">) {
   const state = usePracticeCardsState();
   const sharedActive =
      state === null
         ? undefined
         : {
              pending: state.resume.kind === "pending",
              failed: state.resume.kind === "failed",
              attempt: state.resume.kind === "ok" ? (state.resume.map.get(props.contentId) ?? null) : null,
              retry: state.retry,
           };
   return <PracticeCard {...props} sharedActive={sharedActive} />;
}
