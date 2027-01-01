"use client";

import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import type { PreparationRepository } from "@/lib/preparation/repository";
import type { MixedMock, MockInterviewRoundGuidance, MockLookbackKind, MockLookbackLine } from "@/lib/preparation/types";
import { MOCK_ROUND_TYPE_TEXT } from "@/lib/preparation/mock-display";

/**
 * Looking back inside one mock that has run (the mock-rounds contract amendment): learner-owned self-review
 * in three sections — what went well, what to fix, what to try next time — written per round that ran.
 * A line is 1–200 characters of the learner's own words; the optional written prompts only ever prompt,
 * they never answer. Ticking a to-fix line is the learner's own bookkeeping across mocks and carries no
 * quality meaning: nothing here is a score, a count, a percentage, a correctness claim or a readiness result.
 *
 * Wiring honesty: the reflection-line routes are on backend dev, so this surface is wired. The written
 * prompts still come from the content read, which is not on backend dev — without it the sections simply
 * have no prompts rather than substituted wording.
 */

export const LOOKBACK_SECTIONS: { kind: MockLookbackKind; title: string; tickable: boolean }[] = [
   { kind: "went_well", title: "What went well", tickable: false },
   { kind: "to_fix", title: "What to fix", tickable: true },
   { kind: "try_next_time", title: "What to try next time", tickable: false },
];

function promptsFor(guidance: MockInterviewRoundGuidance[] | null, category: string): MockInterviewRoundGuidance["looking_back_prompts"] | null {
   if (!guidance) return null;
   const wanted = category === "coding" ? ["dsa_coding", "coding"] : [category];
   return guidance.find((entry) => wanted.includes(entry.round_type))?.looking_back_prompts ?? null;
}

function LineRow({ line, tickable, repository, onChanged, onFailed }: { line: MockLookbackLine; tickable: boolean; repository: PreparationRepository; onChanged: () => void; onFailed: () => void }) {
   const [busy, setBusy] = useState(false);
   const act = useCallback(
      async (run: () => Promise<unknown>) => {
         if (busy) return;
         setBusy(true);
         try {
            await run();
            onChanged();
         } catch {
            onFailed();
         } finally {
            setBusy(false);
         }
      },
      [busy, onChanged, onFailed],
   );
   return (
      <li className="flex flex-wrap items-baseline gap-x-3 gap-y-1 border-t border-border py-2 first:border-t-0 first:pt-0">
         {tickable ? (
            <label className="flex min-h-11 items-center gap-2 text-supporting text-muted-foreground">
               <input
                  type="checkbox"
                  checked={line.ticked}
                  disabled={busy}
                  onChange={() => act(() => repository.patchMockLookbackLine(line.id, { ticked: !line.ticked, version: line.version }))}
                  aria-label={line.ticked ? `Unmark "${line.text}" as still to work on` : `Mark "${line.text}" as worked on`}
                  className="size-4"
               />
            </label>
         ) : null}
         <p className={`m-0 flex-1 text-body ${line.ticked && tickable ? "text-muted-foreground line-through" : "text-foreground"}`}>{line.text}</p>
         <button type="button" disabled={busy} onClick={() => act(() => repository.deleteMockLookbackLine(line.id, line.version))} className="min-h-11 text-supporting text-muted-foreground underline-offset-4 hover:underline" aria-label={`Remove "${line.text}"`}>
            Remove
         </button>
      </li>
   );
}

function Section({ round, kind, title, tickable, prompts, lines, repository, onChanged }: {
   round: { position: number; mock_session_id: string; category: keyof typeof MOCK_ROUND_TYPE_TEXT };
   kind: MockLookbackKind;
   title: string;
   tickable: boolean;
   prompts: string[];
   lines: MockLookbackLine[];
   repository: PreparationRepository;
   onChanged: () => void;
}) {
   const [draft, setDraft] = useState("");
   const [busy, setBusy] = useState(false);
   const [failed, setFailed] = useState(false);
   const remaining = 200 - draft.length;

   const add = useCallback(async () => {
      if (busy || !draft.trim()) return;
      setBusy(true);
      setFailed(false);
      try {
         await repository.createMockLookbackLine({ mock_session_id: round.mock_session_id, kind, text: draft.trim() });
         setDraft("");
         onChanged();
      } catch {
         setFailed(true);
      } finally {
         setBusy(false);
      }
   }, [busy, draft, repository, round.mock_session_id, kind, onChanged]);

   return (
      <section aria-label={`${title} — round ${round.position}`} className="mt-4">
         <h4 className="m-0 text-body font-medium text-foreground">{title}</h4>
         {prompts.length > 0 ? (
            <ul className="m-0 mt-1 list-none p-0">
               {prompts.map((prompt, index) => (
                  <li key={index} className="text-supporting text-muted-foreground">
                     {prompt}
                  </li>
               ))}
            </ul>
         ) : null}
         {lines.length > 0 ? (
            <ul className="m-0 mt-2 list-none p-0">
               {lines.map((line) => (
                  <LineRow key={line.id} line={line} tickable={tickable} repository={repository} onChanged={onChanged} onFailed={() => setFailed(true)} />
               ))}
            </ul>
         ) : (
            <p className="mt-2 mb-0 text-supporting text-muted-foreground">Nothing written here yet.</p>
         )}
         <div className="mt-2 flex flex-wrap items-center gap-2">
            <label className="sr-only" htmlFor={`lookback-${round.position}-${kind}`}>
               Add a line to {title}
            </label>
            <input
               id={`lookback-${round.position}-${kind}`}
               value={draft}
               maxLength={200}
               onChange={(event) => setDraft(event.target.value)}
               placeholder="In your own words"
               className="min-h-11 min-w-0 flex-1 rounded-md border border-border bg-transparent px-3 text-body text-foreground"
            />
            <Button type="button" variant="outline" className="min-h-11" disabled={busy || !draft.trim()} onClick={add}>
               Add
            </Button>
         </div>
         {remaining < 20 ? <p className="mt-1 mb-0 text-supporting text-muted-foreground">{remaining} characters left — a line is at most 200.</p> : null}
         {failed ? (
            <p role="alert" className="mt-1 mb-0 text-supporting text-destructive">
               That did not go through. Nothing was written — try again.
            </p>
         ) : null}
      </section>
   );
}

/** The exact text the copy-for-my-own-AI control puts on the clipboard — the learner previews it before copying. */
export function lookbackCopyText(mock: MixedMock, linesByRound: Map<string, MockLookbackLine[]>): string {
   const parts: string[] = [`Looking back on my mock interview${mock.title ? ` "${mock.title}"` : ""} — my own notes, in my own words.`];
   for (const round of mock.rounds) {
      const lines = linesByRound.get(round.mock_session_id) ?? [];
      if (lines.length === 0) continue;
      parts.push(`\nRound ${round.position} (${MOCK_ROUND_TYPE_TEXT[round.category]}, ${round.duration_minutes} min):`);
      for (const section of LOOKBACK_SECTIONS) {
         const sectionLines = lines.filter((line) => line.kind === section.kind);
         if (sectionLines.length === 0) continue;
         parts.push(`${section.title}:`);
         for (const line of sectionLines) parts.push(`- ${line.text}${line.ticked && section.tickable ? " (worked on)" : ""}`);
      }
   }
   return parts.join("\n");
}

export function MockLookingBack({ mock, repository, guidance }: { mock: MixedMock; repository: PreparationRepository; guidance: MockInterviewRoundGuidance[] | null }) {
   // Only rounds that ran carry looking-back writing; a skipped or never-started round has nothing to review.
   const ranRounds = mock.rounds.filter((round) => round.state === "completed" || round.state === "abandoned");
   const readKey = `${mock.id}:${mock.version}`;
   const [result, setResult] = useState<{ key: string; lines: MockLookbackLine[] } | null>(null);
   const [attempt, setAttempt] = useState(0);
   const [copying, setCopying] = useState(false);
   const [copied, setCopied] = useState(false);

   const read = useCallback(() => {
      let cancelled = false;
      const key = readKey;
      repository.listMockLookbackLines({ mixedMockId: mock.id, limit: 100 }).then(
         (list) => !cancelled && setResult({ key, lines: list.items }),
         () => !cancelled && setResult({ key, lines: [] }),
      );
      return () => {
         cancelled = true;
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps -- attempt re-reads on demand
   }, [readKey, repository, attempt]);

   useEffect(() => read(), [read]);

   const lines = result?.key === readKey ? result.lines : [];
   const linesByRound = new Map<string, MockLookbackLine[]>();
   for (const line of lines) {
      const bucket = linesByRound.get(line.mock_session_id) ?? [];
      bucket.push(line);
      linesByRound.set(line.mock_session_id, bucket);
   }
   const reread = useCallback(() => setAttempt((value) => value + 1), []);

   if (ranRounds.length === 0) return null;
   const copyText = lookbackCopyText(mock, linesByRound);
   return (
      <section aria-label="Looking back" className="mt-10">
         <h2 className="m-0 text-heading">Looking back.</h2>
         <p className="mt-2 mb-0 text-body text-muted-foreground">
            Your own review in your own words — never a score or a verdict. What to fix can be ticked off as you work through it; the tick means only that you say it is done.
         </p>
         {ranRounds.map((round) => {
            const prompts = promptsFor(guidance, round.category);
            return (
               <div key={round.position} className="mt-6 border-t border-border pt-4">
                  <h3 className="m-0 text-body font-semibold text-foreground">
                     Round {round.position}: {MOCK_ROUND_TYPE_TEXT[round.category]} · {round.duration_minutes} min
                  </h3>
                  {LOOKBACK_SECTIONS.map((section) => (
                     <Section
                        key={section.kind}
                        round={round}
                        kind={section.kind}
                        title={section.title}
                        tickable={section.tickable}
                        prompts={prompts?.[section.kind] ?? []}
                        lines={(linesByRound.get(round.mock_session_id) ?? []).filter((line) => line.kind === section.kind)}
                        repository={repository}
                        onChanged={reread}
                     />
                  ))}
               </div>
            );
         })}
         <div className="mt-8">
            {copying ? (
               <div className="rounded-md border border-border p-4">
                  <p className="m-0 text-body font-medium text-foreground">Exactly this text goes to your clipboard — nothing is added, nothing is sent anywhere.</p>
                  <pre className="mt-2 mb-0 whitespace-pre-wrap rounded-md bg-muted/40 p-3 text-supporting text-foreground">{copyText}</pre>
                  <div className="mt-3 flex flex-wrap items-center gap-3">
                     <Button
                        type="button"
                        variant="outline"
                        className="min-h-11"
                        onClick={() => {
                           void navigator.clipboard?.writeText(copyText).then(() => setCopied(true));
                        }}
                     >
                        {copied ? "Copied" : "Copy this text"}
                     </Button>
                     <Button type="button" variant="ghost" className="min-h-11" onClick={() => setCopying(false)}>
                        Close
                     </Button>
                  </div>
               </div>
            ) : (
               <Button type="button" variant="outline" className="min-h-11" onClick={() => setCopying(true)}>
                  Copy for my own AI
               </Button>
            )}
         </div>
      </section>
   );
}
