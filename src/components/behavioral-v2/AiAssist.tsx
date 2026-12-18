"use client";

import { useEffect, useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { aiFailureMessage, type AiResult, type CaptureResult, type ClaimContext, type StoryDraft } from "@/lib/behavioral-v2/ai";
import type { BehavioralClient } from "@/lib/behavioral-v2/client";
import { timeline } from "@/lib/behavioral-v2/derive";
import type { Claim, Experience, Framework, Graph } from "@/lib/behavioral-v2/types";
import type { GraphActions } from "./useBehavioralGraph";
import { consentOutcomeMessage, useBehavioralConsent } from "./BehavioralConsentContext";
import { PricingLink } from "./PremiumGate";
import { CLAIM_KIND_LABEL, PANEL, focusSoon } from "./ui";

type Action = Parameters<typeof aiFailureMessage>[1];
const MAX_CONTEXT = 20;

/** The data on success; otherwise the user is told why, and that nothing was saved. */
function useAiCall() {
   const consent = useBehavioralConsent();
   const [pending, setPending] = useState(false);
   const [error, setError] = useState<string | null>(null);
   const [entitlementError, setEntitlementError] = useState(false);
   async function call<T>(action: Action, send: () => Promise<AiResult<T>>): Promise<T | null> {
      setPending(true);
      setError(null);
      setEntitlementError(false);
      try {
         const outcome = await consent.ask();
         if (outcome !== "granted") {
            setError(consentOutcomeMessage(outcome));
            return null;
         }
         let result = await send();
         if (result.status === "failed" && result.code === "ai_consent_required" && consent.active) {
            const again = await consent.ask();
            if (again !== "granted") {
               setError(consentOutcomeMessage(again));
               return null;
            }
            result = await send();
         }
         if (result.status === "ok") return result.data;
         setEntitlementError(result.status === "failed" && result.code === "ai_not_entitled");
         setError(result.status === "unauthenticated" ? "Your session has ended. Sign in again, then try again. Nothing was saved." : aiFailureMessage(result.code, action, result.info));
         return null;
      } finally {
         setPending(false);
      }
   }
   return {
      pending,
      error,
      entitlementError,
      call,
      clear: () => {
         setError(null);
         setEntitlementError(false);
      },
   };
}

function AiError({ message, entitlement = false }: { message: string | null; entitlement?: boolean }) {
   return message ? (
      <p role="alert" className={entitlement ? "rounded-lg border border-border bg-muted/40 p-3 text-sm" : "rounded-lg border border-destructive/40 p-3 text-sm"}>
         {message}
         {entitlement ? (
            <>
               {" "}
               <PricingLink />.
            </>
         ) : null}
      </p>
   ) : null;
}

function Missing({ items, heading }: { items: string[]; heading: string }) {
   if (!items.length) return null;
   return (
      <div className="space-y-1">
         <h5 className="text-sm font-medium">{heading}</h5>
         <ul className="text-muted-foreground list-disc space-y-1 pl-5 text-sm">
            {items.map((m) => (
               <li key={m}>{m}</li>
            ))}
         </ul>
      </div>
   );
}

/** Facts AI may read: confirmed and not confidential. */
export const aiContextOf = (claims: Claim[]): ClaimContext[] =>
   claims.filter((c) => c.status === "confirmed" && c.sensitivity !== "confidential").map((c) => ({ id: c.id, kind: c.kind, text: c.text }));

/**
 * Capture assist: AI reads the notes in the box plus the experience's title and organization, on request.
 * Suggestions are not saved until the user ticks them and saves; they are then posted as `ai_capture` facts,
 * which stay unconfirmed until confirmed one by one.
 */
export function CaptureAssist({
   experience,
   client,
   actions,
   notes,
   confidential,
   fallbackFocus,
}: {
   experience: Experience;
   client: BehavioralClient;
   actions: GraphActions;
   notes: string;
   confidential: boolean;
   fallbackFocus?: { current: HTMLElement | null };
}) {
   const ai = useAiCall();
   const [result, setResult] = useState<CaptureResult | null>(null);
   const [picked, setPicked] = useState<Set<number>>(new Set());
   const suggestButton = useRef<HTMLButtonElement>(null);
   const confidentialNow = useRef(confidential);
   const heading = `capture-ai-${experience.id}`;

   useEffect(() => {
      confidentialNow.current = confidential;
   }, [confidential]);

   const save = async () => {
      if (!result || confidentialNow.current) return;
      const savedAt = new Set<number>();
      for (const i of [...picked].sort((x, y) => x - y)) {
         if (confidentialNow.current) break;
         const s = result.claims[i];
         const r = await actions.run(() => client.addClaim(experience.id, { kind: s.kind, text: s.text, provenance: "ai_capture", source_excerpt: s.source_excerpt, attestation: s.attestation }), "");
         if (r.status !== "ok") break;
         savedAt.add(i);
      }
      const n = savedAt.size;
      setPicked(new Set());
      if (n === picked.size) {
         setResult(null);
         window.setTimeout(() => suggestButton.current?.focus(), 0);
         actions.announce("status", `${n} AI ${n === 1 ? "suggestion" : "suggestions"} saved as unconfirmed. Confirm or edit each one above; nothing counts until you do.`);
      } else {
         // Keep what was not saved on screen, so a retry does not duplicate saved facts.
         setResult({ ...result, claims: result.claims.filter((_, i) => !savedAt.has(i)) });
      }
   };

   return (
      <div className="space-y-3">
         <div className="flex flex-wrap items-center gap-2">
            <Button
               ref={suggestButton}
               size="sm"
               variant="outline"
               disabled={actions.busy || ai.pending || confidential || !notes.trim()}
               aria-describedby={`${heading}-note`}
               onClick={async () => {
                  const data = await ai.call("capture", () => client.ai.capture({ experience_title: experience.title, organization: experience.organization || null, text: notes }));
                  setResult(data);
                  setPicked(new Set());
               }}
            >
               {ai.pending ? "Suggesting…" : "Suggest facts with AI"}
            </Button>
            <span id={`${heading}-note`} className="text-muted-foreground text-xs">
               {confidential ? "AI help is off for confidential notes." : "Sends the notes above with this experience's title and organization. Nothing is saved until you choose."}
            </span>
         </div>
         <AiError message={ai.error} entitlement={ai.entitlementError} />
         {result && !confidential ? (
            <section aria-labelledby={heading} className={`${PANEL} space-y-3`}>
               <h4 id={heading} className="font-semibold">
                  AI suggestions from your notes
               </h4>
               {result.claims.length ? (
                  <fieldset className="space-y-2">
                     <legend className="text-muted-foreground mb-2 text-sm">Tick the ones that are accurate. They are saved unconfirmed, for you to confirm or edit.</legend>
                     {result.claims.map((s, i) => (
                        <label key={`${i}-${s.text}`} className="flex cursor-pointer items-start gap-3 rounded-lg border border-dashed border-border p-3">
                           <input
                              type="checkbox"
                              className="mt-1 size-4 shrink-0"
                              checked={picked.has(i)}
                              onChange={(e) =>
                                 setPicked((p) => {
                                    const next = new Set(p);
                                    if (e.target.checked) next.add(i);
                                    else next.delete(i);
                                    return next;
                                 })
                              }
                           />
                           <span className="min-w-0 flex-1 space-y-1.5">
                              <span className="block text-body break-words">{s.text}</span>
                              <Badge variant="secondary">{CLAIM_KIND_LABEL[s.kind]}</Badge>
                              <span className="text-muted-foreground block border-l-2 border-border pl-3 text-sm break-words">
                                 <span className="sr-only">From your notes: </span>“{s.source_excerpt}”
                              </span>
                           </span>
                        </label>
                     ))}
                  </fieldset>
               ) : (
                  <p className="text-muted-foreground text-sm">No facts could be suggested from these notes.</p>
               )}
               <Missing heading="Still missing from your notes" items={result.missing} />
               <div className="flex flex-wrap gap-2">
                  {result.claims.length ? (
                     <Button size="sm" disabled={actions.busy || confidential || !picked.size} onClick={() => void save()}>
                        Save {picked.size || ""} selected as unconfirmed
                     </Button>
                  ) : null}
                  <Button
                     size="sm"
                     variant="ghost"
                     onClick={() => {
                        setResult(null);
                        focusSoon(() => (suggestButton.current?.disabled ? (fallbackFocus?.current ?? null) : suggestButton.current));
                     }}
                  >
                     Discard suggestions
                  </Button>
               </div>
            </section>
         ) : null}
      </div>
   );
}

/**
 * Story draft: AI arranges the confirmed facts the user ticks into a preview. Nothing is created until "Save as
 * story", which creates the P7 story and then links only the cited facts through the graph route.
 */
export function StoryDraftAssist({ graph, client, actions, onCreated, onCancel }: { graph: Graph; client: BehavioralClient; actions: GraphActions; onCreated: (id: string) => void; onCancel: () => void }) {
   const ai = useAiCall();
   const groups = timeline(graph)
      .map((e) => ({ experience: e, facts: aiContextOf(graph.claims.filter((c) => c.experience_id === e.id)) }))
      .filter((g) => g.facts.length);
   const [picked, setPicked] = useState<Set<string>>(new Set());
   const [title, setTitle] = useState("");
   const [draft, setDraft] = useState<{ sent: ClaimContext[]; result: StoryDraft } | null>(null);
   const previewButton = useRef<HTMLButtonElement>(null);
   const panel = useRef<HTMLElement>(null);
   const all = groups.flatMap((g) => g.facts);
   const heading = "ai-story-draft";
   const firstFact = () => panel.current?.querySelector<HTMLInputElement>('input[type="checkbox"]:not(:disabled)') ?? null;

   const save = async () => {
      if (!draft) return;
      const created = await actions.run(() => client.createStory({ title: draft.result.title, framework: "star", fields: draft.result.fields }), "");
      if (created.status !== "ok") return;
      const ids = draft.result.claim_ids;
      const experiences = [...new Set(graph.claims.filter((c) => ids.includes(c.id)).map((c) => c.experience_id))];
      const linked = await actions.run(() => client.setStoryGraph(created.data.id, { experience_ids: experiences, claim_ids: ids }), "Story saved from the draft, with its facts linked.");
      if (linked.status !== "ok") actions.announce("error", "The story was saved, but its facts could not be linked. Open it and link them from Evidence.");
      onCreated(created.data.id);
   };

   return (
      <section ref={panel} aria-labelledby={heading} className={`${PANEL} space-y-4`}>
         <h4 id={heading} className="font-semibold">
            Draft a story with AI
         </h4>
         {groups.length ? (
            <>
               <fieldset className="space-y-3">
                  <legend className="text-muted-foreground mb-2 text-sm">
                     Tick up to {MAX_CONTEXT} confirmed facts. AI sees only these; confidential and unconfirmed facts are never sent.
                  </legend>
                  {groups.map((g) => (
                     <div key={g.experience.id} className="space-y-1.5">
                        <p className="text-sm font-medium break-words">{g.experience.title}</p>
                        {g.facts.map((f) => (
                           <label key={f.id} className="flex min-h-11 cursor-pointer items-start gap-3 text-sm">
                              <input
                                 type="checkbox"
                                 className="mt-0.5 size-4 shrink-0"
                                 checked={picked.has(f.id)}
                                 disabled={!picked.has(f.id) && picked.size >= MAX_CONTEXT}
                                 onChange={(e) =>
                                    setPicked((p) => {
                                       const next = new Set(p);
                                       if (e.target.checked) next.add(f.id);
                                       else next.delete(f.id);
                                       return next;
                                    })
                                 }
                              />
                              <span className="min-w-0 break-words">{f.text}</span>
                           </label>
                        ))}
                     </div>
                  ))}
               </fieldset>
               <Field label="Title (optional)">
                  <Input value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} />
               </Field>
               <div className="flex flex-wrap gap-2">
                  <Button
                     ref={previewButton}
                     size="sm"
                     variant="outline"
                     disabled={ai.pending || !picked.size}
                     onClick={async () => {
                        const sent = all.filter((f) => picked.has(f.id));
                        const result = await ai.call("draft", () => client.ai.storyFromClaims({ title: title.trim() || null, claims: sent }));
                        setDraft(result ? { sent, result } : null);
                     }}
                  >
                     {ai.pending ? "Drafting…" : "Preview draft"}
                  </Button>
                  <Button size="sm" variant="ghost" onClick={onCancel}>
                     Cancel
                  </Button>
               </div>
            </>
         ) : (
            <div className="space-y-3">
               <p className="text-muted-foreground text-sm">Confirm at least one fact on your timeline first. AI drafts only from confirmed facts.</p>
               <Button size="sm" variant="ghost" onClick={onCancel}>
                  Cancel
               </Button>
            </div>
         )}
         <AiError message={ai.error} entitlement={ai.entitlementError} />
         {draft ? (
            <div className="space-y-3 border-t border-border pt-4" aria-live="polite">
               <p className="text-sm">
                  <Badge variant="outline">Preview, not saved</Badge>
               </p>
               <h5 className="font-semibold break-words">{draft.result.title}</h5>
               <dl className="space-y-2">
                  {Object.entries(draft.result.fields).map(([k, v]) => (
                     <div key={k}>
                        <dt className="text-sm font-medium capitalize">{k}</dt>
                        <dd className={v ? "text-body break-words" : "text-muted-foreground text-sm italic"}>{v || "Missing: no fact covers this yet."}</dd>
                     </div>
                  ))}
               </dl>
               <p className="text-muted-foreground text-sm">
                  Uses {draft.result.claim_ids.length} of the {draft.sent.length} facts you ticked; only those are linked when you save.
               </p>
               <Missing heading="Missing from this story" items={draft.result.missing} />
               <div className="flex flex-wrap gap-2">
                  <Button size="sm" disabled={actions.busy} onClick={() => void save()}>
                     Save as story
                  </Button>
                  <Button
                     size="sm"
                     variant="ghost"
                     onClick={() => {
                        setDraft(null);
                        focusSoon(() => (previewButton.current?.disabled ? firstFact() : previewButton.current));
                     }}
                  >
                     Discard draft
                  </Button>
               </div>
            </div>
         ) : null}
      </section>
   );
}

/**
 * Mapping assist: AI reads the story's confirmed, non-confidential facts. Each suggestion is saved unaccepted
 * (`origin: suggested`) and counts toward readiness only once the user accepts it; Dismiss deletes it.
 */
export function useMappingAssist(client: BehavioralClient, actions: GraphActions) {
   const ai = useAiCall();
   const [rationale, setRationale] = useState<Record<string, string>>({});
   const [missing, setMissing] = useState<string[]>([]);
   const suggest = async (storyId: string, title: string, facts: ClaimContext[], framework: Framework, taken: Set<string>) => {
      setMissing([]);
      const result = await ai.call("map", () => client.ai.mapCompetencies({ title, claims: facts.slice(0, MAX_CONTEXT), frameworks: [framework] }));
      if (!result) return;
      setMissing(result.missing);
      const notes: Record<string, string> = {};
      const fresh = result.mappings.filter((m) => !taken.has(`${m.framework}:${m.competency_id}`));
      for (const m of fresh) {
         const r = await actions.run(() => client.addMapping(storyId, { framework: m.framework, competency_id: m.competency_id, strength: m.strength, origin: "suggested", attestation: m.attestation }), "");
         if (r.status !== "ok") break;
         notes[`${m.framework}:${m.competency_id}`] = m.rationale;
      }
      setRationale((x) => ({ ...x, ...notes }));
      const n = Object.keys(notes).length;
      if (n) actions.announce("status", `${n} AI ${n === 1 ? "suggestion" : "suggestions"} added. Accept or dismiss each one; suggestions don't count until accepted.`);
      else if (result.mappings.length && fresh.length === result.mappings.length) return;
      else if (result.mappings.length) actions.announce("status", "AI suggested only competencies this story already has.");
      else if (!result.missing.length) actions.announce("status", "No competency suggestions for these facts.");
   };
   return { ...ai, rationale, missing, suggest };
}
export { AiError, Missing };
