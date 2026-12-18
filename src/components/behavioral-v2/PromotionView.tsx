"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import type { BehavioralClient } from "@/lib/behavioral-v2/client";
import type { CoverageStatus, Graph, ProfileSuggestionResult, PromotionCriterion, PromotionPacket, PromotionReadiness } from "@/lib/behavioral-v2/types";
import { cn } from "@/lib/utils";
import { PremiumBadge, PremiumLockedPanel, PricingLink } from "./PremiumGate";
import { CLAIM_KIND_LABEL, failureText, FOCUS_VISIBLE_RING, PANEL, SELECT, focusSoon } from "./ui";
import type { GraphActions } from "./useBehavioralGraph";

type Props = {
   graph: Graph;
   graphRevision: number;
   client: BehavioralClient;
   actions: GraphActions;
};

const STATUS_LABEL: Record<CoverageStatus, string> = { covered: "Covered", thin: "Thin", gap: "Gap" };
const statusVariant = (status: CoverageStatus) => (status === "covered" ? "secondary" : status === "thin" ? "outline" : "destructive");
const kindLabel = (kind: keyof typeof CLAIM_KIND_LABEL) => CLAIM_KIND_LABEL[kind];

function claimOption(text: string) {
   return text.length > 100 ? `${text.slice(0, 97)}…` : text;
}

/** Level 3 Inside lens: criteria are user-entered, evidence rows are live links, and every artifact is copy-only. */
export function PromotionView({ graph, graphRevision, client, actions }: Props) {
   const [readiness, setReadiness] = useState<PromotionReadiness | null>(null);
   const [locked, setLocked] = useState(false);
   const [loadError, setLoadError] = useState<string | null>(null);
   const [selectedId, setSelectedId] = useState<string | null>(null);
   const [editing, setEditing] = useState<PromotionCriterion | null>(null);
   const [confirmCriterion, setConfirmCriterion] = useState<string | null>(null);
   const [confirmEvidence, setConfirmEvidence] = useState<string | null>(null);
   const editCriterionButton = useRef<HTMLButtonElement>(null);
   const deleteCriterionButton = useRef<HTMLButtonElement>(null);
   const cancelCriterionButton = useRef<HTMLButtonElement>(null);
   const cancelEvidenceButton = useRef<HTMLButtonElement>(null);
   const removeEvidenceButtons = useRef(new Map<string, HTMLButtonElement>());
   const introHeading = useRef<HTMLHeadingElement>(null);
   const criterionHeading = useRef<HTMLHeadingElement>(null);
   const [evidenceChoice, setEvidenceChoice] = useState("");
   const [includePacketConfidential, setIncludePacketConfidential] = useState(false);
   const [packet, setPacket] = useState<PromotionPacket | null>(null);
   const [packetCopied, setPacketCopied] = useState(false);
   const [suggestionIds, setSuggestionIds] = useState<string[]>([]);
   const [includeSuggestionConfidential, setIncludeSuggestionConfidential] = useState(false);
   const [suggestions, setSuggestions] = useState<ProfileSuggestionResult | null>(null);
   const [copiedSurface, setCopiedSurface] = useState<"resume" | "linkedin" | null>(null);
   const [artifactRevision, setArtifactRevision] = useState(graphRevision);

   if (artifactRevision !== graphRevision) {
      setArtifactRevision(graphRevision);
      setPacket(null);
      setPacketCopied(false);
      setSuggestions(null);
      setCopiedSurface(null);
      setIncludeSuggestionConfidential(false);
   }

   const reload = async () => {
      const result = await client.getPromotion();
      if (result.status === "ok") {
         setReadiness(result.data);
         setLocked(false);
         setLoadError(null);
      } else if (result.status === "entitlement") {
         setReadiness(null);
         setLocked(true);
         setLoadError(null);
      } else {
         setLocked(false);
         setLoadError(failureText(result));
      }
      return result;
   };

   useEffect(() => {
      let live = true;
      void client.getPromotion().then((result) => {
         if (!live) return;
         if (result.status === "ok") {
            setReadiness(result.data);
            setLocked(false);
            setLoadError(null);
         } else if (result.status === "entitlement") {
            setReadiness(null);
            setLocked(true);
            setLoadError(null);
         } else {
            setLocked(false);
            setLoadError(failureText(result));
         }
      });
      return () => {
         live = false;
      };
   }, [client, graph]);

   const rows = readiness?.criteria ?? [];
   const nextCriterionPosition = rows.length ? Math.max(...rows.map((row) => row.criterion.position)) + 1 : 0;
   const selected = rows.find((row) => row.criterion.id === selectedId) ?? rows[0] ?? null;
   const linked = new Set(selected?.evidence.map((row) => row.claim_id) ?? []);
   const evidenceChoices = graph.claims.filter((claim) => claim.status !== "rejected" && !linked.has(claim.id));
   const confirmedClaims = graph.claims.filter((claim) => claim.status === "confirmed");
   const confidentialSelected = confirmedClaims.filter((claim) => suggestionIds.includes(claim.id) && claim.sensitivity === "confidential").length;

   const addCriterion = async (input: { label: string; level_name: string; position: string }) => {
      const position = input.position.trim() === "" ? undefined : Number(input.position);
      const result = await actions.run(
         () => client.createPromotionCriterion({ label: input.label, level_name: input.level_name, ...(position === undefined ? {} : { position }) }),
         "Promotion criterion saved.",
      );
      if (result.status === "ok") {
         setSelectedId(result.data.id);
         await reload();
         setEditing(null);
      }
      return result.status === "ok";
   };

   const updateCriterion = async (row: PromotionCriterion, input: { label: string; level_name: string; position: string }) => {
      const result = await actions.run(
         () => client.updatePromotionCriterion(row.id, { label: input.label, level_name: input.level_name, position: Number(input.position), expected_version: row.version }),
         "Promotion criterion updated.",
      );
      if (result.status === "conflict") await reload();
      if (result.status === "ok") {
         await reload();
         setEditing(null);
      }
      return result.status === "ok";
   };

   const deleteCriterion = async (row: PromotionCriterion) => {
      const result = await actions.run(() => client.deletePromotionCriterion(row.id), "Criterion and its evidence links deleted. Facts and stories were not deleted.");
      if (result.status === "ok") {
         setConfirmCriterion(null);
         if (selectedId === row.id) setSelectedId(null);
         await reload();
         focusSoon(() => introHeading.current);
      }
   };

   const addEvidence = async () => {
      if (!selected || !evidenceChoice) return;
      const result = await actions.run(() => client.addPromotionEvidence(selected.criterion.id, evidenceChoice), "Evidence linked. Confirmations and corrections update it live.");
      if (result.status === "ok") {
         setEvidenceChoice("");
         await reload();
      }
   };

   const removeEvidence = async (claimId: string) => {
      if (!selected) return;
      const result = await actions.run(() => client.deletePromotionEvidence(selected.criterion.id, claimId), "Evidence link removed. The fact itself was not deleted.");
      if (result.status === "ok") {
         setConfirmEvidence(null);
         await reload();
         focusSoon(() => criterionHeading.current);
      }
   };

   const generatePacket = async () => {
      const result = await actions.run(() => client.getPromotionPacket(includePacketConfidential), "Packet generated. It is derived fresh and never stored.");
      if (result.status === "ok") {
         setPacket(result.data);
         setPacketCopied(false);
      }
   };

   const copyPacket = async () => {
      if (!packet) return;
      try {
         await navigator.clipboard.writeText(packet.markdown);
         setPacketCopied(true);
         actions.announce("status", "Packet markdown copied. Nothing was posted or sent.");
      } catch {
         actions.announce("error", "Copy failed in this browser. Select the packet text and copy it manually.");
      }
   };

   const toggleSuggestionClaim = (id: string) => {
      const next = suggestionIds.includes(id) ? suggestionIds.filter((claimId) => claimId !== id) : [...suggestionIds, id];
      setSuggestionIds(next);
      if (!confirmedClaims.some((claim) => next.includes(claim.id) && claim.sensitivity === "confidential")) setIncludeSuggestionConfidential(false);
   };

   const generateSuggestions = async () => {
      const selectedClaims = confirmedClaims.filter((claim) => suggestionIds.includes(claim.id));
      const result = await actions.run(
         () =>
            client.profileSuggestion({
               claims: selectedClaims.map((claim) => ({ id: claim.id, kind: claim.kind, text: claim.text })),
               include_confidential: includeSuggestionConfidential,
            }),
         "Copy-only profile suggestions generated. Nothing was stored or posted.",
      );
      if (result.status === "ok") {
         setSuggestions(result.data.result);
         setCopiedSurface(null);
         setIncludeSuggestionConfidential(false);
      }
   };

   const copySurface = async (surface: "resume" | "linkedin") => {
      if (!suggestions) return;
      const rowsForSurface = surface === "resume" ? suggestions.resume : suggestions.linkedin;
      try {
         await navigator.clipboard.writeText(rowsForSurface.map((row) => row.text).join("\n\n"));
         setCopiedSurface(surface);
         actions.announce("status", `${surface === "resume" ? "Résumé" : "LinkedIn"} text copied. Review it before using it anywhere.`);
      } catch {
         actions.announce("error", "Copy failed in this browser. Select the suggestion text and copy it manually.");
      }
   };

   if (locked) {
      return (
         <PremiumLockedPanel
            title="Promotion readiness"
            description="Promotion criteria tracking, evidence packets, and copy-only profile suggestions require Premium. Your timeline, story map, readiness, company plans, and export/delete remain available on Free."
         />
      );
   }
   if (loadError) return <p role="alert">{loadError}</p>;
   if (!readiness) return <p role="status">Loading promotion readiness…</p>;

   return (
      <div className="space-y-6">
         <section className={`${PANEL} space-y-4`} aria-labelledby="bv2-promotion-intro">
            <div className="space-y-1">
               <div className="flex flex-wrap items-center gap-2">
                  <h3 id="bv2-promotion-intro" ref={introHeading} tabIndex={-1} className={`rounded-sm text-h4 font-semibold ${FOCUS_VISIBLE_RING}`}>
                     Promotion readiness
                  </h3>
                  <PremiumBadge />
               </div>
               <p className="text-muted-foreground max-w-3xl text-sm">
                  Enter the criteria from your own ladder and link facts you already own. This is evidence coverage for reflection, not a score, performance assessment,
                  recommendation or prediction. Requires Premium; <PricingLink />.
               </p>
            </div>
            <CriterionForm
               key={editing ? `${editing.id}-${editing.version}` : `new-${nextCriterionPosition}`}
               editing={editing}
               busy={actions.busy}
               count={nextCriterionPosition}
               onCancel={() => {
                  setEditing(null);
                  focusSoon(() => editCriterionButton.current);
               }}
               onCreate={addCriterion}
               onUpdate={updateCriterion}
            />
         </section>

         {!rows.length ? (
            <div className={`${PANEL} space-y-2`}>
               <h3 className="text-h4 font-semibold">No criteria yet</h3>
               <p className="text-muted-foreground text-sm">Add a criterion above, then link confirmed or suggested facts as evidence. Only confirmed facts count.</p>
            </div>
         ) : (
            <div className="grid gap-4 xl:grid-cols-[320px_minmax(0,1fr)]">
               <aside className="space-y-3" aria-label="Promotion criteria">
                  <div className="flex items-baseline justify-between gap-2">
                     <h3 className="text-sm font-semibold">Inside lens</h3>
                     <span className="text-muted-foreground text-xs">
                        {readiness.summary.covered} covered · {readiness.summary.thin} thin · {readiness.summary.gap} gaps
                     </span>
                  </div>
                  <ol className="space-y-2">
                     {rows.map((row) => (
                        <li key={row.criterion.id}>
                           <button
                              type="button"
                              aria-current={selected?.criterion.id === row.criterion.id}
                              onClick={() => {
                                 setSelectedId(row.criterion.id);
                                 setConfirmEvidence(null);
                                 setConfirmCriterion(null);
                              }}
                              className={cn(
                                 "w-full rounded-xl border p-3 text-left transition-colors focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none",
                                 selected?.criterion.id === row.criterion.id ? "border-primary bg-primary/5" : "border-border bg-card hover:bg-accent/50",
                              )}
                           >
                              <span className="flex items-start justify-between gap-2">
                                 <span className="min-w-0">
                                    <span className="block truncate text-sm font-medium">{row.criterion.label}</span>
                                    <span className="text-muted-foreground mt-1 block text-xs">
                                       {row.criterion.level_name} · position {row.criterion.position}
                                    </span>
                                 </span>
                                 <Badge variant={statusVariant(row.status)}>{STATUS_LABEL[row.status]}</Badge>
                              </span>
                              <span className="text-muted-foreground mt-2 block text-xs">
                                 {row.confirmed_evidence_count} confirmed · {row.non_counting_evidence_count} not counting
                              </span>
                           </button>
                        </li>
                     ))}
                  </ol>
               </aside>

               {selected ? (
                  <section className={`${PANEL} space-y-5`} aria-labelledby="bv2-promotion-criterion">
                     <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0">
                           <p className="text-muted-foreground text-xs">{selected.criterion.level_name}</p>
                           <h3 id="bv2-promotion-criterion" ref={criterionHeading} tabIndex={-1} className={`rounded-sm text-h4 font-semibold ${FOCUS_VISIBLE_RING}`}>
                              {selected.criterion.label}
                           </h3>
                           <p className="text-muted-foreground mt-1 text-sm">
                              {STATUS_LABEL[selected.status]}: {selected.confirmed_evidence_count} confirmed evidence {selected.confirmed_evidence_count === 1 ? "fact" : "facts"};{" "}
                              {selected.non_counting_evidence_count} linked {selected.non_counting_evidence_count === 1 ? "fact" : "facts"} not counting.
                           </p>
                        </div>
                        <div className="flex flex-wrap gap-2">
                           <Button ref={editCriterionButton} type="button" variant="outline" size="sm" onClick={() => setEditing(selected.criterion)} disabled={actions.busy}>
                              Edit criterion
                           </Button>
                           {confirmCriterion === selected.criterion.id ? (
                              <>
                                 <Button type="button" variant="destructive" size="sm" onClick={() => void deleteCriterion(selected.criterion)} disabled={actions.busy}>
                                    Confirm delete
                                 </Button>
                                 <Button
                                    ref={cancelCriterionButton}
                                    type="button"
                                    variant="ghost"
                                    size="sm"
                                    onClick={() => {
                                       setConfirmCriterion(null);
                                       focusSoon(() => deleteCriterionButton.current);
                                    }}
                                    disabled={actions.busy}
                                 >
                                    Cancel
                                 </Button>
                              </>
                           ) : (
                              <Button
                                 ref={deleteCriterionButton}
                                 type="button"
                                 variant="outline"
                                 size="sm"
                                 onClick={() => {
                                    setConfirmCriterion(selected.criterion.id);
                                    focusSoon(() => cancelCriterionButton.current);
                                 }}
                                 disabled={actions.busy}
                              >
                                 Delete criterion
                              </Button>
                           )}
                        </div>
                     </div>

                     <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_auto] md:items-end">
                        <Field label="Link evidence" description="Suggested and confirmed facts can be linked. Rejected facts cannot. Only confirmed facts count.">
                           <select className={SELECT} value={evidenceChoice} onChange={(event) => setEvidenceChoice(event.target.value)} disabled={actions.busy}>
                              <option value="">Choose a fact</option>
                              {evidenceChoices.map((claim) => (
                                 <option key={claim.id} value={claim.id}>
                                    [{kindLabel(claim.kind)}] {claimOption(claim.text)}
                                 </option>
                              ))}
                           </select>
                        </Field>
                        <Button type="button" disabled={!evidenceChoice || actions.busy} onClick={() => void addEvidence()}>
                           Link evidence
                        </Button>
                     </div>

                     {!selected.evidence.length ? (
                        <p className="text-muted-foreground text-sm">No evidence is linked yet.</p>
                     ) : (
                        <ol className="space-y-3">
                           {selected.evidence.map((row) => (
                              <li key={row.claim_id} className="rounded-xl border border-border p-3">
                                 <div className="flex flex-wrap items-start justify-between gap-3">
                                    <div className="min-w-0 flex-1">
                                       <div className="flex flex-wrap items-center gap-2">
                                          <Badge variant="outline">{kindLabel(row.claim.kind)}</Badge>
                                          <Badge variant={row.claim.status === "confirmed" ? "secondary" : "outline"}>{row.claim.status === "confirmed" ? "Counts" : "Not counting"}</Badge>
                                          {row.claim.sensitivity === "confidential" ? <Badge variant="outline">Confidential</Badge> : null}
                                       </div>
                                       <p className="mt-2 text-sm">{row.claim.text}</p>
                                       <p className="text-muted-foreground mt-1 text-xs">
                                          {row.experience.title}
                                          {row.experience.organization ? ` · ${row.experience.organization}` : ""}
                                          {row.claim.status !== "confirmed" ? ` · ${row.claim.status} facts stay visible but do not count` : ""}
                                       </p>
                                    </div>
                                    {confirmEvidence === row.claim_id ? (
                                       <div className="flex gap-2">
                                          <Button type="button" variant="destructive" size="sm" onClick={() => void removeEvidence(row.claim_id)} disabled={actions.busy}>
                                             Confirm remove
                                          </Button>
                                          <Button
                                             ref={cancelEvidenceButton}
                                             type="button"
                                             variant="ghost"
                                             size="sm"
                                             onClick={() => {
                                                setConfirmEvidence(null);
                                                focusSoon(() => removeEvidenceButtons.current.get(row.claim_id) ?? null);
                                             }}
                                             disabled={actions.busy}
                                          >
                                             Cancel
                                          </Button>
                                       </div>
                                    ) : (
                                       <Button
                                          ref={(element) => {
                                             if (element) removeEvidenceButtons.current.set(row.claim_id, element);
                                             else removeEvidenceButtons.current.delete(row.claim_id);
                                          }}
                                          type="button"
                                          variant="outline"
                                          size="sm"
                                          onClick={() => {
                                             setConfirmEvidence(row.claim_id);
                                             focusSoon(() => cancelEvidenceButton.current);
                                          }}
                                          disabled={actions.busy}
                                       >
                                          Remove link
                                       </Button>
                                    )}
                                 </div>
                              </li>
                           ))}
                        </ol>
                     )}
                  </section>
               ) : null}
            </div>
         )}

         <div className="grid gap-4 xl:grid-cols-2">
            <section className={`${PANEL} space-y-4`} aria-labelledby="bv2-promotion-packet">
               <div className="space-y-1">
                  <h3 id="bv2-promotion-packet" className="text-h4 font-semibold">
                     Packet export
                  </h3>
                  <p className="text-muted-foreground text-sm">Markdown is generated fresh for review and copying. It is never stored, emailed or posted.</p>
               </div>
               <label className="flex items-start gap-2 text-sm">
                  <input
                     type="checkbox"
                     className="mt-1 size-4 accent-primary"
                     checked={includePacketConfidential}
                     onChange={(event) => {
                        setIncludePacketConfidential(event.target.checked);
                        setPacket(null);
                     }}
                     disabled={actions.busy}
                  />
                  <span>Include facts marked confidential in this packet</span>
               </label>
               <div className="flex flex-wrap gap-2">
                  <Button type="button" onClick={() => void generatePacket()} disabled={actions.busy}>
                     Generate packet
                  </Button>
                  <Button type="button" variant="outline" onClick={() => void copyPacket()} disabled={!packet || actions.busy}>
                     {packetCopied ? "Copied" : "Copy markdown"}
                  </Button>
               </div>
               {packet ? (
                  <div className="space-y-2">
                     <p className="text-muted-foreground text-xs">
                        Generated {new Date(packet.generated_at).toLocaleString()} · {packet.omitted_confidential_count} confidential omitted · {packet.omitted_unconfirmed_count} unconfirmed omitted
                     </p>
                     <pre className="max-h-96 overflow-auto rounded-xl border border-border bg-muted/30 p-3 text-xs whitespace-pre-wrap">{packet.markdown}</pre>
                  </div>
               ) : null}
            </section>

            <section className={`${PANEL} space-y-4`} aria-labelledby="bv2-profile-suggestions">
               <div className="space-y-1">
                  <h3 id="bv2-profile-suggestions" className="text-h4 font-semibold">
                     Copy-only profile suggestions
                  </h3>
                  <p className="text-muted-foreground text-sm">
                     Choose confirmed facts. The fake assistant regroups their exact text for résumé and LinkedIn drafts; it never posts, sends or updates an account.
                  </p>
               </div>
               {!confirmedClaims.length ? (
                  <p className="text-muted-foreground text-sm">Confirm facts in Timeline before generating profile text.</p>
               ) : (
                  <>
                     <div className="max-h-48 space-y-2 overflow-auto rounded-xl border border-border p-3">
                        {confirmedClaims.map((claim) => (
                           <label key={claim.id} className="flex items-start gap-2 text-sm">
                              <input type="checkbox" className="mt-1 size-4 accent-primary" checked={suggestionIds.includes(claim.id)} onChange={() => toggleSuggestionClaim(claim.id)} disabled={actions.busy} />
                              <span>
                                 <span className="font-medium">{kindLabel(claim.kind)}</span>
                                 {claim.sensitivity === "confidential" ? " · confidential" : ""}: {claim.text}
                              </span>
                           </label>
                        ))}
                     </div>
                     {confidentialSelected ? (
                        <label className="flex items-start gap-2 rounded-xl border border-border p-3 text-sm">
                           <input type="checkbox" className="mt-1 size-4 accent-primary" checked={includeSuggestionConfidential} onChange={(event) => setIncludeSuggestionConfidential(event.target.checked)} disabled={actions.busy} />
                           <span>I understand {confidentialSelected} selected confidential {confidentialSelected === 1 ? "fact" : "facts"} will be used in copy-only text</span>
                        </label>
                     ) : null}
                     {suggestionIds.length > 20 ? <p className="text-destructive text-sm">Choose at most 20 facts for one suggestion request.</p> : null}
                     <Button type="button" onClick={() => void generateSuggestions()} disabled={!suggestionIds.length || suggestionIds.length > 20 || actions.busy || (confidentialSelected > 0 && !includeSuggestionConfidential)}>
                        Generate copy-only suggestions
                     </Button>
                     {suggestions ? (
                        <div className="space-y-4">
                           {suggestions.missing.length ? (
                              <div className="rounded-xl border border-border bg-muted/30 p-3 text-sm">
                                 <p className="font-medium">Before relying on this</p>
                                 <ul className="mt-1 list-disc space-y-1 pl-5">
                                    {suggestions.missing.map((item) => (
                                       <li key={item}>{item}</li>
                                    ))}
                                 </ul>
                              </div>
                           ) : null}
                           <SuggestionSurface title="Résumé" rows={suggestions.resume} copied={copiedSurface === "resume"} onCopy={() => void copySurface("resume")} />
                           <SuggestionSurface title="LinkedIn" rows={suggestions.linkedin} copied={copiedSurface === "linkedin"} onCopy={() => void copySurface("linkedin")} />
                        </div>
                     ) : null}
                  </>
               )}
            </section>
         </div>
      </div>
   );
}

function CriterionForm({
   editing,
   busy,
   count,
   onCreate,
   onUpdate,
   onCancel,
}: {
   editing: PromotionCriterion | null;
   busy: boolean;
   count: number;
   onCreate: (input: { label: string; level_name: string; position: string }) => Promise<boolean>;
   onUpdate: (row: PromotionCriterion, input: { label: string; level_name: string; position: string }) => Promise<boolean>;
   onCancel: () => void;
}) {
   const [label, setLabel] = useState(editing?.label ?? "");
   const [level, setLevel] = useState(editing?.level_name ?? "");
   const [position, setPosition] = useState(editing ? String(editing.position) : String(count));
   const [error, setError] = useState<string | null>(null);
   const [submitting, setSubmitting] = useState(false);
   const labelInput = useRef<HTMLInputElement>(null);
   const pending = busy || submitting;

   useEffect(() => {
      if (editing) focusSoon(() => labelInput.current);
   }, [editing]);

   const submit = async (event: FormEvent) => {
      event.preventDefault();
      const numeric = Number(position);
      if (!label.trim() || label.trim().length > 200) {
         setError("Enter a criterion label between 1 and 200 characters.");
         return;
      }
      if (!level.trim() || level.trim().length > 80) {
         setError("Enter a level name between 1 and 80 characters.");
         return;
      }
      if (!Number.isInteger(numeric) || numeric < 0) {
         setError("Enter a whole-number position of zero or more.");
         return;
      }
      setError(null);
      setSubmitting(true);
      try {
         const input = { label: label.trim(), level_name: level.trim(), position };
         if (editing) await onUpdate(editing, input);
         else await onCreate(input);
         if (!editing) {
            setLabel("");
            setLevel("");
         }
      } finally {
         setSubmitting(false);
      }
   };

   return (
      <form onSubmit={(event) => void submit(event)} className="grid gap-3 rounded-xl border border-border p-3 md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_120px_auto] md:items-end">
         <Field label="Criterion" description={editing ? "Edit the criterion exactly as your ladder states it." : "Write the criterion yourself; InterviewNotes does not infer the ladder."} required>
            <Input ref={labelInput} value={label} onChange={(event) => setLabel(event.target.value)} maxLength={200} disabled={pending} />
         </Field>
         <Field label="Level" required>
            <Input value={level} onChange={(event) => setLevel(event.target.value)} maxLength={80} disabled={pending} placeholder="Senior" />
         </Field>
         <Field label="Position" required>
            <Input value={position} inputMode="numeric" onChange={(event) => setPosition(event.target.value)} disabled={pending} />
         </Field>
         <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={pending}>
               {editing ? "Save criterion" : "Add criterion"}
            </Button>
            {editing ? (
               <Button type="button" variant="ghost" onClick={onCancel} disabled={pending}>
                  Cancel edit
               </Button>
            ) : null}
         </div>
         {error ? (
            <p role="alert" className="text-destructive text-sm md:col-span-4">
               {error}
            </p>
         ) : null}
      </form>
   );
}

function SuggestionSurface({ title, rows, copied, onCopy }: { title: string; rows: { kind: string; text: string }[]; copied: boolean; onCopy: () => void }) {
   return (
      <section className="space-y-2 rounded-xl border border-border p-3" aria-label={`${title} suggestions`}>
         <div className="flex items-center justify-between gap-2">
            <h4 className="text-sm font-semibold">{title}</h4>
            <Button type="button" variant="outline" size="sm" onClick={onCopy}>
               {copied ? "Copied" : `Copy ${title}`}
            </Button>
         </div>
         {!rows.length ? (
            <p className="text-muted-foreground text-sm">No {title.toLowerCase()} draft was generated.</p>
         ) : (
            <div className="space-y-2">
               {rows.map((row, index) => (
                  <div key={`${row.kind}-${index}`} className="rounded-lg bg-muted/30 p-3">
                     <p className="text-muted-foreground text-xs font-medium uppercase tracking-wide">{row.kind}</p>
                     <p className="mt-1 whitespace-pre-wrap text-sm">{row.text}</p>
                  </div>
               ))}
            </div>
         )}
      </section>
   );
}
