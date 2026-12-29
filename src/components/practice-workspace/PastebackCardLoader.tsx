"use client";

import { useEffect, useState } from "react";
import { pastebackEnabled } from "@/lib/practice/pasteback/pastebackEnabled";
import type { AssembleInput } from "@/lib/practice/pasteback/assemblePrompt";
import type { TranscriptEventOut } from "@/lib/practice-workspace/types";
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

/** The reviewed platform-owned paste-back free-Lesson allowlist with routes (contract §3.5;
    specs technical-practice/pasteback-free-lesson-allowlist.json v1, merged in specs#461).
    Sorted by code in ascending UTF-16 order, exactly as reviewed. Render-time access is still
    re-verified before any entry links — a no-longer-free code fails closed as plain text. */
export const PASTEBACK_FREE_LESSONS: readonly PastebackLessonLink[] = [
   { code: "amazon-leadership-principles", title: "Amazon Leadership Principles", href: "/lessons/amazon-leadership-principles" },
   { code: "anatomy-of-a-model-request", title: "Anatomy of a model request: tokens, context and latency", href: "/lessons/anatomy-of-a-model-request" },
   { code: "behavioral-prep-engineering-manager", title: "Behavioral interviews for first-line engineering managers", href: "/lessons/behavioral-prep-engineering-manager" },
   { code: "behavioral-prep-sde-1", title: "Behavioral interviews at SDE-1", href: "/lessons/behavioral-prep-sde-1" },
   { code: "behavioral-prep-sde-2", title: "Behavioral interviews at SDE-2", href: "/lessons/behavioral-prep-sde-2" },
   { code: "behavioral-prep-sde-3", title: "Behavioral interviews at SDE-3", href: "/lessons/behavioral-prep-sde-3" },
   { code: "containing-model-failure", title: "Containing failure: checks, fallbacks and human review", href: "/lessons/containing-model-failure" },
   { code: "data-quality-checks-for-ml", title: "Data quality checks for ML", href: "/lessons/data-quality-checks-for-ml" },
   { code: "evaluating-generated-output", title: "Evaluating output you cannot unit-test", href: "/lessons/evaluating-generated-output" },
   { code: "evaluating-retrieval-and-grounded-answers", title: "Evaluating retrieval and grounded answers", href: "/lessons/evaluating-retrieval-and-grounded-answers" },
   { code: "feature-stores-offline-and-online", title: "Feature stores: offline and online", href: "/lessons/feature-stores-offline-and-online" },
   { code: "googleyness-and-leadership", title: "Googleyness & Leadership", href: "/lessons/googleyness-and-leadership" },
   { code: "grounding-answers-in-data", title: "Grounding answers in your own data", href: "/lessons/grounding-answers-in-data" },
   { code: "leading-ml-platform-direction", title: "Leading ML platform direction", href: "/lessons/leading-ml-platform-direction" },
   { code: "metric-and-launch-disagreements", title: "Metric and launch disagreements", href: "/lessons/metric-and-launch-disagreements" },
   { code: "ml-ai-interview-loops", title: "ML and AI interview loops", href: "/lessons/ml-ai-interview-loops" },
   { code: "ml-incidents-you-owned", title: "ML incidents you owned", href: "/lessons/ml-incidents-you-owned" },
   { code: "ml-pipeline-orchestration", title: "ML pipeline orchestration", href: "/lessons/ml-pipeline-orchestration" },
   { code: "model-registry-and-promotion", title: "Model registry and promotion", href: "/lessons/model-registry-and-promotion" },
   { code: "model-won-offline-lost-online", title: "When the model won offline and lost online", href: "/lessons/model-won-offline-lost-online" },
   { code: "production-retrieval-pipelines-and-freshness", title: "Production retrieval pipelines: indexing, freshness and recovery", href: "/lessons/production-retrieval-pipelines-and-freshness" },
   { code: "prompt-injection-through-retrieved-content", title: "Prompt injection through retrieved content", href: "/lessons/prompt-injection-through-retrieved-content" },
   { code: "reproducible-training", title: "Reproducible training", href: "/lessons/reproducible-training" },
   { code: "research-to-production-handoffs", title: "Research-to-production handoffs", href: "/lessons/research-to-production-handoffs" },
   { code: "responsible-ai-decisions", title: "Responsible AI decisions", href: "/lessons/responsible-ai-decisions" },
   { code: "role-guide-ai-engineer", title: "Role guide: AI engineer", href: "/lessons/role-guide-ai-engineer" },
   { code: "role-guide-ml-engineer", title: "Role guide: ML engineer", href: "/lessons/role-guide-ml-engineer" },
   { code: "role-guide-mlops-engineer", title: "Role guide: MLOps and ML platform engineer", href: "/lessons/role-guide-mlops-engineer" },
   { code: "serving-within-a-latency-and-cost-budget", title: "Serving a model within a latency and cost budget", href: "/lessons/serving-within-a-latency-and-cost-budget" },
   { code: "training-serving-skew", title: "Training-serving skew", href: "/lessons/training-serving-skew" },
];

function flattenBlocks(blocks: (PromptMarkdownBlock | PromptCalloutBlock)[]): string[] {
   const out: string[] = [];
   for (const block of blocks) {
      if (block.type === "markdown") out.push(block.text);
      else for (const child of block.children) out.push(child.text);
   }
   return out;
}

interface GraphSnapshot {
   nodes: { id: string; type: string; subtype?: string | null; label?: string; explanation?: string; boundary?: string | null }[];
   edges: { id: string; from: string; to: string; kind?: string; label?: string; explanation?: string }[];
   boundaries: { id: string; type: string; label?: string }[];
}

/** Every interview event starts with who or what it came from (contract §2.2). */
const EVENT_PREFIX: Record<string, string> = {
   interviewer: "Interviewer: ",
   learner: "Learner: ",
   stage_check: "Stage check: ",
   followup_posed: "Follow-up question: ",
};

function assembleInput(detail: AttemptDetailOut, graph: GraphSnapshot | null, transcriptEvents: readonly TranscriptEventOut[]): Omit<AssembleInput, "freeLessons" | "category"> {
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
         if (text.trim() !== "") interviewEvents.push({ seq: event.seq, text: `Clarification: ${text}` });
      } else if (event.kind === "self_question") {
         if (event.text.trim() !== "") interviewEvents.push({ seq: event.seq, text: `Learner question: ${event.text}` });
      }
   }
   for (const event of transcriptEvents) {
      // A posed follow-up is stored twice server-side: as the interviewer turn that posed it and as
      // the followup record. The `Follow-up question:` record is the canonical one (contract §2.1).
      if (event.kind === "interviewer" && event.interviewer?.move === "pose_followup") continue;
      const prefix = EVENT_PREFIX[event.kind];
      if (!prefix) continue;
      if (event.text.trim() === "" && event.kind !== "stage_check") continue;
      // A stage check is its summary plus the questions the interviewer actually asked (contract §2.1
      // item 3), exactly as the interviewer panel presents them.
      const lines = event.text.trim() === "" ? [] : [`${prefix}${event.text}`];
      if (event.kind === "stage_check") {
         if (lines.length === 0) lines.push(prefix.trimEnd());
         for (const question of event.check?.questions ?? []) {
            if (question.text.trim() !== "") lines.push(question.text);
         }
      }
      // History and transcript share one attempt sequence: ordering is the real seq, not the source.
      interviewEvents.push({ seq: event.seq, text: lines.join("\n") });
   }
   return {
      problemTitle: detail.challenge?.title ?? "Practice problem",
      targetSeniority: detail.target_seniority,
      promptText: detail.challenge ? flattenBlocks(detail.challenge.prompt) : [],
      mlSubsections: detail.challenge?.stages?.find((stage) => stage.position === "ml_reasoning")?.subsections,
      stageWork: detail.stage_work.map((work) => ({ position: work.position, fields: work.fields })),
      assumptions,
      interviewEvents,
      diagramNodes: graph?.nodes ?? [],
      diagramEdges: graph?.edges ?? [],
      diagramBoundaries: graph?.boundaries ?? [],
   };
}

type LoadState = "pending" | "ok" | "failed";

export function PastebackCardLoader({ detail, onGoToStage }: { detail: AttemptDetailOut; onGoToStage?: (position: Position) => void }) {
   const session = usePracticeSession();
   const enabled = pastebackEnabled();
   const [free, setFree] = useState(false);
   const [graph, setGraph] = useState<GraphSnapshot | null>(null);
   // The transcript events keep their `interviewer` and `check` payloads: the move decides
   // deduplication against the posed-followup record, and the stage-check questions are the
   // interviewer's own learner-visible text (contract §2.1 item 3).
   const [transcript, setTranscript] = useState<TranscriptEventOut[]>([]);
   const [diagramState, setDiagramState] = useState<LoadState>("pending");
   // A non-AI attempt has no transcript to load: its state is ok from the first render, never
   // set synchronously inside an effect (the hooks lint forbids the cascading render).
   const noTranscript = detail.mode !== "ai" || !session.client.getTranscript;
   const [transcriptState, setTranscriptState] = useState<LoadState>(() => (noTranscript ? "ok" : "pending"));
   const [round, setRound] = useState(0);
   // The pasted draft lives here, not in the card: a load retry remounts the card and would drop it.
   // It resets only when the attempt itself changes, never on a retry round.
   const [paste, setPaste] = useState("");
   const [pasteAttempt, setPasteAttempt] = useState(detail.id);
   if (pasteAttempt !== detail.id) {
      setPasteAttempt(detail.id);
      setPaste("");
   }

   // A retry or a new attempt resets the loads. The reset happens during render — the documented
   // adjusting-state pattern — never synchronously inside the effect, which the hooks lint forbids.
   const [seenKey, setSeenKey] = useState(`${detail.id}:${round}`);
   const key = `${detail.id}:${round}`;
   if (seenKey !== key) {
      setSeenKey(key);
      setDiagramState("pending");
      setTranscriptState(noTranscript ? "ok" : "pending");
   }

   useEffect(() => {
      if (!enabled) return;
      let current = true;
      void session.client.capability(detail.content_id, { signal: session.signal }).then((result) => {
         if (!current || session.signal.aborted) return;
         if (result.status === "ok" && result.data.plan === "free") setFree(true);
      });
      session.client.getDiagram(detail.id, { signal: session.signal }).then((result) => {
         if (!current || session.signal.aborted) return;
         if (result.status === "ok") {
            setGraph({
               nodes: result.data.graph.nodes.map((node) => ({ id: node.id, type: node.type, subtype: node.subtype, label: node.label, explanation: node.explanation, boundary: node.boundary })),
               edges: result.data.graph.edges.map((edge) => ({ id: edge.id, from: edge.from, to: edge.to, kind: edge.kind, label: edge.tag, explanation: edge.explanation })),
               boundaries: result.data.graph.boundaries.map((boundary) => ({ id: boundary.id, type: boundary.type, label: boundary.label })),
            });
            setDiagramState("ok");
         } else {
            setDiagramState("failed");
         }
      });
      if (!noTranscript) {
         // Page through the whole transcript at the server's maximum page size: the default page
         // would silently cut a long attempt, and a cut transcript is a wrong prompt (§2.1 item 3).
         const PAGE = 200;
         void (async () => {
            const events: TranscriptEventOut[] = [];
            let afterSeq: number | undefined;
            for (;;) {
               const result = await session.client.getTranscript?.(detail.id, { afterSeq, limit: PAGE }, { signal: session.signal });
               if (!current || session.signal.aborted) return;
               if (!result || result.status !== "ok") {
                  setTranscriptState("failed");
                  return;
               }
               events.push(...result.data.events);
               if (result.data.events.length < PAGE) break;
               const last = result.data.events[result.data.events.length - 1];
               if (last.seq === afterSeq) break;
               afterSeq = last.seq;
            }
            setTranscript(events);
            setTranscriptState("ok");
         })();
      }
      return () => {
         current = false;
      };
   }, [enabled, session, detail, round, noTranscript]);

   if (!enabled || !free || !session.owner) return null;
   if (diagramState === "pending" || transcriptState === "pending") return null;
   // Contract §2.2: a failed diagram or transcript load makes copying unavailable with a retry —
   // [none] would tell the chat the learner's work does not exist. A load that succeeds empty
   // serializes as [none] and stays copyable.
   const copyBlocker = diagramState === "failed" || transcriptState === "failed" ? { onRetry: () => setRound((value) => value + 1) } : null;
   return <PastebackShowcase userId={session.owner} attemptId={detail.id} category={detail.category} assemble={assembleInput(detail, graph, transcript)} lessons={PASTEBACK_FREE_LESSONS} onGoToStage={onGoToStage} copyBlocker={copyBlocker} paste={paste} onPasteChange={setPaste} />;
}
