"use client";

import { useEffect, useState } from "react";
import { pastebackEnabled } from "@/lib/practice/pasteback/pastebackEnabled";
import type { AssembleInput } from "@/lib/practice/pasteback/assemblePrompt";
import type { AttemptDetailOut, Position, PromptCalloutBlock, PromptMarkdownBlock } from "@/lib/practice-workspace/types";
import type { PastebackLessonLink } from "./PastebackShowcase";
import { PastebackShowcase } from "./PastebackShowcase";
import { usePracticeSession } from "./practiceSession";

/**
 * Loads what the paste-back card needs and renders it on the review's final step, Free learners
 * only: the capability answer must say plan "free" (Premium members have the platform evaluation;
 * an unknown plan shows nothing rather than guessing). Everything passed to the assembler is
 * already learner-visible in the attempt detail, the saved diagram and the revealed transcript.
 * Behind default-off NEXT_PUBLIC_PRACTICE_PASTEBACK_ENABLED.
 */

/** The reviewed platform-owned paste-back free-Lesson allowlist with routes (contract §3.5). Empty
    until the platform list is reviewed — nothing links then, exactly as the contract requires. */
export const PASTEBACK_FREE_LESSONS: readonly PastebackLessonLink[] = [];

function flattenBlocks(blocks: (PromptMarkdownBlock | PromptCalloutBlock)[]): string[] {
   const out: string[] = [];
   for (const block of blocks) {
      if (block.type === "markdown") out.push(block.text);
      else for (const child of block.children) out.push(child.text);
   }
   return out;
}

function assembleInput(detail: AttemptDetailOut, graph: { nodes: { id: string; type: string; label?: string; explanation?: string }[]; edges: { id: string; from: string; to: string; explanation?: string }[] } | null, transcriptEvents: { seq: number; kind: string; text: string }[]): Omit<AssembleInput, "freeLessons" | "category"> {
   const history = detail.history ?? [];
   const assumptions = history.filter((event) => event.kind === "assumption_declared").map((event) => event.text);
   const interviewEvents: { seq: number; text: string }[] = [];
   // Contract §2.1: the prompt carries interviewer/clarification text actually revealed to this learner
   // and the learner's own words — never authored hint content, which is not certainly inside the
   // allowlist. The revealed clarification's answer text lives in `revealed_clarifications`; the
   // history event is only the marker, so the answer comes from the reveal record keyed by its event.
   const answersByEvent = new Map((detail.revealed_clarifications ?? []).map((reveal) => [reveal.event_id, reveal]));
   for (const event of history) {
      if (event.kind === "clarification_reveal") {
         const reveal = answersByEvent.get(event.event_id);
         const text = reveal ? `${reveal.title}: ${reveal.answer}` : event.text;
         if (text.trim() !== "") interviewEvents.push({ seq: event.seq, text });
      } else if (event.kind === "self_question") {
         if (event.text.trim() !== "") interviewEvents.push({ seq: event.seq, text: `You asked: ${event.text}` });
      }
   }
   for (const event of transcriptEvents) {
      if ((event.kind === "interviewer" || event.kind === "learner") && event.text.trim() !== "") interviewEvents.push({ seq: 1_000_000 + event.seq, text: event.text });
   }
   return {
      problemTitle: detail.challenge?.title ?? "Practice problem",
      targetSeniority: detail.target_seniority,
      promptText: detail.challenge ? flattenBlocks(detail.challenge.prompt) : [],
      stageWork: detail.stage_work.map((work) => ({ position: work.position, fields: work.fields })),
      assumptions,
      interviewEvents,
      diagramNodes: graph?.nodes ?? [],
      diagramEdges: graph?.edges ?? [],
   };
}

export function PastebackCardLoader({ detail, onGoToStage }: { detail: AttemptDetailOut; onGoToStage?: (position: Position) => void }) {
   const session = usePracticeSession();
   const enabled = pastebackEnabled();
   const [free, setFree] = useState(false);
   const [graph, setGraph] = useState<{ nodes: { id: string; type: string; label?: string; explanation?: string }[]; edges: { id: string; from: string; to: string; explanation?: string }[] } | null>(null);
   const [transcript, setTranscript] = useState<{ seq: number; kind: string; text: string }[]>([]);
   const [ready, setReady] = useState(false);

   useEffect(() => {
      if (!enabled) return;
      let current = true;
      // Copy is unavailable until every load has settled: a prompt copied early would silently miss
      // the learner's diagram or interview text. A failed load settles as empty — the diagram and
      // transcript subsections then read [none], which is honest, rather than blocking forever.
      const settle = () => {
         if (current && !session.signal.aborted) setReady(true);
      };
      void session.client.capability(detail.content_id, { signal: session.signal }).then((result) => {
         if (!current || session.signal.aborted) return;
         if (result.status === "ok" && result.data.plan === "free") setFree(true);
      });
      const diagramLoad = session.client.getDiagram(detail.id, { signal: session.signal }).then((result) => {
         if (!current || session.signal.aborted) return;
         if (result.status === "ok") {
            setGraph({
               nodes: result.data.graph.nodes.map((node) => ({ id: node.id, type: node.type, label: node.label, explanation: node.explanation })),
               edges: result.data.graph.edges.map((edge) => ({ id: edge.id, from: edge.from, to: edge.to, explanation: edge.explanation })),
            });
         }
      });
      const transcriptLoad =
         detail.mode === "ai" && session.client.getTranscript
            ? session.client.getTranscript(detail.id, {}, { signal: session.signal }).then((result) => {
                 if (!current || session.signal.aborted) return;
                 if (result.status === "ok") setTranscript(result.data.events.map((event) => ({ seq: event.seq, kind: event.kind, text: event.text })));
              })
            : Promise.resolve();
      void Promise.allSettled([diagramLoad, transcriptLoad]).then(settle);
      return () => {
         current = false;
      };
   }, [enabled, session, detail]);

   if (!enabled || !ready || !free || !session.owner) return null;
   return <PastebackShowcase userId={session.owner} attemptId={detail.id} category={detail.category} assemble={assembleInput(detail, graph, transcript)} lessons={PASTEBACK_FREE_LESSONS} onGoToStage={onGoToStage} />;
}
