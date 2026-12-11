"use client";

import { useMemo, useRef, useState, type KeyboardEvent } from "react";
import { createConsentClient } from "@/components/prepare/ai/consent/consentClient";
import { Button } from "@/components/ui/button";
import { createBehavioralClient, type BehavioralClient } from "@/lib/behavioral-v2/client";
import { EMPTY_GRAPH, isGrounded, pendingClaims, readiness } from "@/lib/behavioral-v2/derive";
import { createFakeBehavioralApi, type ClaimRevision } from "@/lib/behavioral-v2/fake";
import { sampleGraph } from "@/lib/behavioral-v2/fixture";
import type { GraphSource } from "@/lib/behavioral-v2/flag";
import { isCheckInPreference, isGraph, isImportBatch, isPracticeSession, isPromotionCriterion, isPromotionEvidenceLink, isRecallCard, isStoryRehearsal, withLegacyMissions } from "@/lib/behavioral-v2/guards";
import type { CheckInPreference, Competency, Framework, Graph, ImportBatch, PracticeSession, PromotionCriterion, PromotionEvidenceLink, QuestionOption, RecallCard, StoryRehearsal } from "@/lib/behavioral-v2/types";
import { createClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";
import { BehavioralConsentProvider } from "./BehavioralConsentContext";
import { CheckInView } from "./CheckInView";
import { DataPanel } from "./DataPanel";
import { MissionView } from "./MissionView";
import { PracticeView } from "./PracticeView";
import { PremiumBadge, PricingLink } from "./PremiumGate";
import { clearAllAnswerDrafts } from "./practiceDrafts";
import { PromotionView } from "./PromotionView";
import { RecallView } from "./RecallView";
import { ReadinessView } from "./ReadinessView";
import { StoryMapView } from "./StoryMapView";
import { TimelineView } from "./TimelineView";
import { useBehavioralGraph } from "./useBehavioralGraph";
import { VIEWS, type View } from "./views";


const PREMIUM_VIEWS: ReadonlySet<View> = new Set(["checkin", "recall", "promotion", "practice"]);

export const STORAGE_KEY = "interviewnotes.behavioral-v2.fake-graph.v1";

type Props = {
   source: GraphSource;
   /** API origin for `source: "api"`; null when the environment has none. */
   apiUrl: string | null;
   competencies: readonly Competency[];
   questions: readonly QuestionOption[];
   /** False when catalog questions could not be read; they are then not offered. */
   questionsReadable?: boolean;
   /** Level 2 pasted-JD fit capability; default off. */
   jdFitEnabled?: boolean;
   /** Level 2 résumé/profile-text import capability; default off. */
   importEnabled?: boolean;
   /** Level 2 recall/flashcard scheduling capability; default off. */
   recallEnabled?: boolean;
   /** Level 2 in-app weekly check-in capability; default off. */
   checkInEnabled?: boolean;
   /** Level 3 promotion readiness capability; default off. */
   promotionEnabled?: boolean;
   initialView?: View;
   /** Deep-linked practice session restored after a refresh when the practice view is enabled. */
   initialPracticeSessionId?: string | null;
   /** Per-capability Level 2 gates; default off even when the Behavioral V2 preview is on. */
   missionsEnabled?: boolean;
   textMockEnabled?: boolean;
   voiceEnabled?: boolean;
   /** Test seams: a token reader and a `fetch` (normally the fake's) to drive the real client. */
   getAccessToken?: () => Promise<string | null>;
   fetch?: typeof fetch;
};

async function sessionToken(): Promise<string | null> {
   const { data } = await createClient().auth.getSession();
   return data.session?.access_token ?? null;
}

function storedGraph(): Graph | null {
   try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      const parsed: unknown = withLegacyMissions(raw ? JSON.parse(raw) : null);
      return isGraph(parsed) ? parsed : null;
   } catch {
      return null;
   }
}

const REVISIONS_KEY = `${STORAGE_KEY}:revisions`;

const PRACTICE_KEY = `${STORAGE_KEY}:practice-sessions`;

function storedPracticeSessions(): PracticeSession[] {
   try {
      const raw = window.localStorage.getItem(PRACTICE_KEY);
      const parsed: unknown = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) && parsed.every(isPracticeSession) ? parsed : [];
   } catch {
      return [];
   }
}

function storedRevisions(): ClaimRevision[] {
   try {
      const raw = window.localStorage.getItem(REVISIONS_KEY);
      const parsed: unknown = raw ? JSON.parse(raw) : [];
      const ok =
         Array.isArray(parsed) &&
         parsed.every((r) => typeof r?.claim_id === "string" && Number.isInteger(r?.claim_version) && typeof r?.text === "string" && typeof r?.kind === "string" && typeof r?.status === "string");
      return ok ? parsed : [];
   } catch {
      return [];
   }
}

function persist(graph: Graph, revisions: ClaimRevision[] = [], practiceSessions: PracticeSession[] = []) {
   try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(graph));
      window.localStorage.setItem(REVISIONS_KEY, JSON.stringify(revisions));
      window.localStorage.setItem(PRACTICE_KEY, JSON.stringify(practiceSessions));
   } catch {
      // Storage blocked: the fake keeps working in memory for this tab.
   }
}

const IMPORTS_KEY = `${STORAGE_KEY}:imports`;

function storedImportBatches(): ImportBatch[] {
   try {
      const raw = window.localStorage.getItem(IMPORTS_KEY);
      const parsed: unknown = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) && parsed.every(isImportBatch) ? parsed : [];
   } catch {
      return [];
   }
}

function persistImportBatches(batches: ImportBatch[]) {
   try {
      window.localStorage.setItem(IMPORTS_KEY, JSON.stringify(batches));
   } catch {
      // Storage blocked: the fake keeps working in memory for this tab.
   }
}

const RECALL_KEY = `${STORAGE_KEY}:recall`;

function storedRecallState(): { cards: RecallCard[]; rehearsals: StoryRehearsal[] } {
   if (typeof window === "undefined") return { cards: [], rehearsals: [] };
   try {
      const raw = window.localStorage.getItem(RECALL_KEY);
      const parsed: unknown = raw ? JSON.parse(raw) : {};
      if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return { cards: [], rehearsals: [] };
      const cards = "cards" in parsed ? parsed.cards : [];
      const rehearsals = "rehearsals" in parsed ? parsed.rehearsals : [];
      return {
         cards: Array.isArray(cards) && cards.every(isRecallCard) ? cards : [],
         rehearsals: Array.isArray(rehearsals) && rehearsals.every(isStoryRehearsal) ? rehearsals : [],
      };
   } catch {
      return { cards: [], rehearsals: [] };
   }
}

function persistRecallState(cards: RecallCard[], rehearsals: StoryRehearsal[]) {
   try {
      window.localStorage.setItem(RECALL_KEY, JSON.stringify({ cards, rehearsals }));
   } catch {
      // Storage blocked: the fake keeps working in memory for this tab.
   }
}


const CHECK_IN_KEY = `${STORAGE_KEY}:check-in`;

function storedCheckInPreference(): CheckInPreference | null {
   if (typeof window === "undefined") return null;
   try {
      const raw = window.localStorage.getItem(CHECK_IN_KEY);
      const parsed: unknown = raw ? JSON.parse(raw) : null;
      return isCheckInPreference(parsed) ? parsed : null;
   } catch {
      return null;
   }
}

function persistCheckInPreference(preference: CheckInPreference | null) {
   try {
      if (preference) window.localStorage.setItem(CHECK_IN_KEY, JSON.stringify(preference));
      else window.localStorage.removeItem(CHECK_IN_KEY);
   } catch {
      // Storage blocked: the fake keeps working in memory for this tab.
   }
}

const PROMOTION_KEY = `${STORAGE_KEY}:promotion`;

function storedPromotionState(): { criteria: PromotionCriterion[]; evidence: PromotionEvidenceLink[] } {
   if (typeof window === "undefined") return { criteria: [], evidence: [] };
   try {
      const raw = window.localStorage.getItem(PROMOTION_KEY);
      const parsed: unknown = raw ? JSON.parse(raw) : {};
      if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return { criteria: [], evidence: [] };
      const criteria = "criteria" in parsed ? parsed.criteria : [];
      const evidence = "evidence" in parsed ? parsed.evidence : [];
      return {
         criteria: Array.isArray(criteria) && criteria.every(isPromotionCriterion) ? criteria : [],
         evidence: Array.isArray(evidence) && evidence.every(isPromotionEvidenceLink) ? evidence : [],
      };
   } catch {
      return { criteria: [], evidence: [] };
   }
}

function persistPromotionState(criteria: PromotionCriterion[], evidence: PromotionEvidenceLink[]) {
   try {
      window.localStorage.setItem(PROMOTION_KEY, JSON.stringify({ criteria, evidence }));
   } catch {
      // Storage blocked: the fake keeps working in memory for this tab.
   }
}

/** A local fake client: the real client over the in-browser fake, persisted to this browser only. */
function fakeClient(initial: Graph, initialRevisions: ClaimRevision[] = [], initialPracticeSessions: PracticeSession[] = [], initialImportBatches: ImportBatch[] = [], initialRecall = storedRecallState(), initialCheckIn = storedCheckInPreference(), initialPromotion = storedPromotionState()): BehavioralClient {
   const api = createFakeBehavioralApi({
      initial,
      initialRevisions,
      initialPracticeSessions,
      initialImportBatches,
      initialRecallCards: initialRecall.cards,
      initialRehearsals: initialRecall.rehearsals,
      initialCheckInPreference: initialCheckIn,
      initialPromotionCriteria: initialPromotion.criteria,
      initialPromotionEvidence: initialPromotion.evidence,
      onChange: persist,
      onImportBatches: persistImportBatches,
      onRecallState: persistRecallState,
      onCheckInPreference: persistCheckInPreference,
      onPromotionState: persistPromotionState,
   });
   return createBehavioralClient({ baseUrl: "http://fake.local", getAccessToken: async () => "local-fake", fetch: api.fetch });
}

export function BehavioralWorkspace(props: Props) {
   const { source, apiUrl } = props;
   const [generation, setGeneration] = useState(0);
   const [client, setClient] = useState<BehavioralClient | null>(() => {
      if (props.fetch) return createBehavioralClient({ baseUrl: apiUrl ?? "http://fake.local", getAccessToken: props.getAccessToken ?? (async () => "test"), fetch: props.fetch });
      if (source === "api") return apiUrl ? createBehavioralClient({ baseUrl: apiUrl, getAccessToken: props.getAccessToken ?? sessionToken }) : null;
      const stored = typeof window !== "undefined" ? storedGraph() : null;
      return stored ? fakeClient(stored, storedRevisions(), storedPracticeSessions(), storedImportBatches()) : fakeClient(sampleGraph());
   });

   const consentClient = useMemo(
      () =>
         source === "api" && (apiUrl || props.fetch)
            ? createConsentClient({
                 baseUrl: apiUrl ?? "http://fake.local",
                 getAccessToken: props.getAccessToken ?? sessionToken,
                 fetch: props.fetch,
              })
            : null,
      [source, apiUrl, props.getAccessToken, props.fetch],
   );

   if (!client) {
      return <p role="alert">The preparation service is not configured for this environment.</p>;
   }
   return (
      <BehavioralConsentProvider consentClient={consentClient}>
         <Workspace
            key={generation}
            {...props}
            client={client}
            onReset={
               source === "fake" && !props.fetch
                  ? (sample) => {
                       clearAllAnswerDrafts();
                       const graph = sample ? sampleGraph() : structuredClone(EMPTY_GRAPH);
                       persist(graph, [], []);
                       persistImportBatches([]);
                       persistRecallState([], []);
                       persistCheckInPreference(null);
                       persistPromotionState([], []);
                       setClient(fakeClient(graph, [], [], [], { cards: [], rehearsals: [] }, null, { criteria: [], evidence: [] }));
                       setGeneration((g) => g + 1);
                    }
                  : undefined
            }
         />
      </BehavioralConsentProvider>
   );
}

function Workspace({ client, source, competencies, questions, questionsReadable = true, jdFitEnabled = false, importEnabled = false, recallEnabled = false, checkInEnabled = false, promotionEnabled = false, initialView = "timeline", initialPracticeSessionId = null, missionsEnabled = false, textMockEnabled = false, voiceEnabled = false, onReset }: Props & { client: BehavioralClient; onReset?: (sample: boolean) => void }) {
   const { graph, loadError, notice, busy, run, announce, revision } = useBehavioralGraph(client);
   const actions = useMemo(() => ({ run, busy, announce }), [run, busy, announce]);
   const views = VIEWS.filter((v) => (missionsEnabled || v !== "missions") && (recallEnabled || v !== "recall") && (textMockEnabled || v !== "practice") && (checkInEnabled || v !== "checkin") && (promotionEnabled || v !== "promotion")) as View[];
   const initialAllowed = (initialView !== "missions" || missionsEnabled) && (initialView !== "recall" || recallEnabled) && (initialView !== "practice" || textMockEnabled) && (initialView !== "checkin" || checkInEnabled) && (initialView !== "promotion" || promotionEnabled);
   const [view, setView] = useState<View>(initialAllowed ? initialView : "timeline");
   const [storyId, setStoryId] = useState<string | null>(null);
   const [experienceId, setExperienceId] = useState<string | null>(null);
   const [startExperience, setStartExperience] = useState(false);
   const [draftExperienceId, setDraftExperienceId] = useState<string | null>(null);
   const [filter, setFilter] = useState<Competency | null>(null);
   const [framework, setFramework] = useState<Framework>("general");
   const [checkInAnswer, setCheckInAnswer] = useState("");
   const [checkInTarget, setCheckInTarget] = useState("");
   const tabs = useRef<Partial<Record<View, HTMLButtonElement | null>>>({});

   const go = (next: View) => {
      setView(next);
      if (next !== "timeline") setStartExperience(false);
      const url = new URL(window.location.href);
      url.searchParams.set("view", next);
      window.history.replaceState(window.history.state, "", url);
   };

   const openView = (next: View) => {
      go(next);
      tabs.current[next]?.focus();
   };

   const openStory = (id: string) => {
      setStoryId(id);
      setFilter(null);
      setDraftExperienceId(null);
      openView("stories");
   };
   const openExperience = (id: string) => {
      setExperienceId(id);
      go("timeline");
      requestAnimationFrame(() => document.getElementById(`exp-${id}-card`)?.focus());
   };

   if (loadError && !graph) return <p role="alert">{loadError}</p>;
   if (!graph) return <p role="status">Loading your experience graph…</p>;

   const pending = pendingClaims(graph).length;
   const grounded = graph.stories.filter((s) => isGrounded(graph, s.id)).length;
   const ready = readiness(graph, competencies, framework);
   const labels: Record<View, string> = {
      room: "Room",
      timeline: "Timeline",
      stories: "Story map",
      checkin: "Check-in",
      recall: "Recall",
      readiness: "Evidence Grid",
      promotion: "Promotion",
      missions: "Company plans",
      practice: "Text mock",
   };

   const onTabKey = (event: KeyboardEvent<HTMLButtonElement>) => {
      const i = views.indexOf(view);
      const next =
         event.key === "ArrowRight" ? views[(i + 1) % views.length] : event.key === "ArrowLeft" ? views[(i + views.length - 1) % views.length] : event.key === "Home" ? views[0] : event.key === "End" ? views[views.length - 1] : null;
      if (!next) return;
      event.preventDefault();
      openView(next);
   };

   return (
      <div className="min-w-0 space-y-5">
         <div role="tablist" aria-label="Behavioral preparation views" className="grid grid-cols-3 gap-x-1 border-y border-border sm:flex sm:flex-wrap">
            {views.map((v) => (
               <button
                  key={v}
                  ref={(el) => {
                     tabs.current[v] = el;
                  }}
                  type="button"
                  role="tab"
                  id={`bv2-tab-${v}`}
                  aria-selected={view === v}
                  aria-controls={view === v ? `bv2-panel-${v}` : undefined}
                  tabIndex={view === v ? 0 : -1}
                  onClick={() => go(v)}
                  onKeyDown={onTabKey}
                  className={cn(
                     "flex min-h-11 flex-col items-start justify-center gap-0.5 border-b-2 px-2 py-1 text-left text-sm font-medium focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring sm:flex-row sm:items-center sm:gap-2 sm:px-3",
                     view === v ? "border-primary bg-card text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
                  )}
               >
                  {labels[v]}
                  {PREMIUM_VIEWS.has(v) ? <PremiumBadge compact /> : null}
               </button>
            ))}
         </div>

         <div aria-live="polite" role="status" className={cn("text-sm", notice?.tone !== "status" && "sr-only")}>
            {notice?.tone === "status" ? notice.text : ""}
         </div>
         {notice?.tone === "error" ? (
            <p
               role="alert"
               key={notice.seq}
               className={cn(
                  "rounded-lg border p-3 text-sm",
                  notice.entitlement ? "border-border bg-muted/40 text-foreground" : "text-destructive border-destructive/40",
               )}
            >
               {notice.text}
               {notice.entitlement ? (
                  <>
                     {" "}
                     <PricingLink />.
                  </>
               ) : null}
            </p>
         ) : null}

         <section role="tabpanel" id={`bv2-panel-${view}`} aria-labelledby={`bv2-tab-${view}`} tabIndex={0} className="min-w-0 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring">
            <h2 className="sr-only">{labels[view]}</h2>
            {view === "room" ? (
               <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(16rem,1fr)]">
                  <section className="space-y-4 rounded-xl border border-border bg-card p-5 sm:p-7">
                     <p className="font-mono text-xs tracking-wide text-muted-foreground uppercase">Prepare · Answer · Review</p>
                     <h3 className="text-h3 font-semibold">{graph.experiences.length ? "Practice with evidence" : "Start with one experience"}</h3>
                     <p className="max-w-prose text-sm text-muted-foreground">
                        {graph.experiences.length
                           ? "Choose a story, check the evidence behind it, and rehearse how you’ll tell it."
                           : "Add a role, project, or incident. Capture what you did and what changed, then turn your confirmed facts into a story."}
                     </p>
                     <div className="flex flex-wrap gap-2">
                        {textMockEnabled && graph.experiences.length ? <Button onClick={() => openView("practice")}>Open text mock</Button> : null}
                        <Button variant={textMockEnabled && graph.experiences.length ? "outline" : "default"} onClick={() => {
                           setStartExperience(!graph.experiences.length);
                           openView("timeline");
                        }}>
                           {graph.experiences.length ? "Open experiences" : "Add an experience"}
                        </Button>
                        {importEnabled && !graph.experiences.length ? <p className="w-full text-sm text-muted-foreground">You can paste résumé or profile text after adding an experience.</p> : null}
                     </div>
                  </section>
                  <section className="space-y-3 border-t border-border pt-4 lg:border-t-0 lg:border-l lg:pt-1 lg:pl-5">
                     <h3 className="text-h4 font-semibold">Before the interview</h3>
                     <ul className="divide-y divide-border border-y border-border text-sm">
                        <li className="flex flex-wrap items-center justify-between gap-1 py-2">
                           <span>{pending ? `${pending} ${pending === 1 ? "fact to review" : "facts to review"}` : `${grounded} grounded ${grounded === 1 ? "story" : "stories"}`}</span>
                           <Button variant="ghost" size="sm" onClick={() => openView(pending ? "timeline" : "stories")}>{pending ? "Review facts" : "Open story map"}</Button>
                        </li>
                        <li className="flex flex-wrap items-center justify-between gap-1 py-2">
                           <span>{ready.gap} {ready.gap === 1 ? "competency gap" : "competency gaps"}</span>
                           <Button variant="ghost" size="sm" onClick={() => openView("readiness")}>Open Evidence Grid</Button>
                        </li>
                        {missionsEnabled ? <li className="py-2"><Button variant="outline" size="sm" onClick={() => openView("missions")}>Choose a company plan</Button></li> : null}
                     </ul>
                     <p className="text-sm text-muted-foreground">On Free, you can prepare manually with your timeline, stories, and Evidence Grid. <a href="#bv2-data" className="font-medium underline underline-offset-4">Export and deletion</a> remain available.{textMockEnabled ? " Text mocks and AI debriefs require Premium." : ""}</p>
                  </section>
               </div>
            ) : view === "timeline" ? (
               <TimelineView
                  graph={graph}
                  client={client}
                  actions={actions}
                  importEnabled={importEnabled}
                  startExperience={startExperience}
                  focusExperienceId={experienceId}
                  onOpenStory={openStory}
                  onStartStory={(id) => {
                     setStoryId(null);
                     setFilter(null);
                     setDraftExperienceId(id);
                     openView("stories");
                  }}
               />
            ) : view === "stories" ? (
               <StoryMapView
                  key={draftExperienceId ?? "map"}
                  graph={graph}
                  client={client}
                  actions={actions}
                  competencies={competencies}
                  questions={questions}
                  questionsReadable={questionsReadable}
                  selectedId={storyId}
                  onSelect={setStoryId}
                  draftExperienceId={draftExperienceId}
                  filter={filter}
                  onClearFilter={() => setFilter(null)}
                  onOpenExperience={openExperience}
               />
            ) : view === "checkin" ? (
               <CheckInView graph={graph} client={client} actions={actions} answer={checkInAnswer} onAnswerChange={setCheckInAnswer} targetChoice={checkInTarget} onTargetChoice={setCheckInTarget} />
            ) : view === "recall" ? (
               <RecallView graph={graph} client={client} actions={actions} />
            ) : view === "promotion" ? (
               <PromotionView graph={graph} graphRevision={revision} client={client} actions={actions} />
            ) : view === "readiness" ? (
               <ReadinessView
                  graph={graph}
                  client={client}
                  competencies={competencies}
                  framework={framework}
                  jdFitEnabled={jdFitEnabled}
                  onFramework={setFramework}
                  onFindStories={(c) => {
                     setFilter(c);
                     setStoryId(null);
                     setDraftExperienceId(null);
                     openView("stories");
                  }}
                  onReviewFacts={() => openView("timeline")}
                  onOpenStory={openStory}
               />
            ) : view === "missions" ? (
               <MissionView
                  graph={graph}
                  client={client}
                  actions={actions}
                  competencies={competencies}
                  onOpenStory={openStory}
                  onOpenStories={() => openView("stories")}
               />
            ) : (
               <PracticeView graph={graph} client={client} actions={actions} questions={questions} voiceEnabled={voiceEnabled} initialSessionId={initialPracticeSessionId} onReviewFacts={(id) => id ? openExperience(id) : openView("timeline")} onReviewEvidence={() => openView("readiness")} onRehearse={recallEnabled ? () => openView("recall") : undefined} />
            )}
         </section>

         <DataPanel client={client} actions={actions} source={source} importEnabled={importEnabled} refreshKey={graph} onReset={onReset} />
      </div>
   );
}
