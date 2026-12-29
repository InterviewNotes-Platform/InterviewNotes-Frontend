import { Children, type ComponentPropsWithoutRef, type ReactNode } from "react";
import Link from "next/link";
import ReactMarkdown, { type ExtraProps } from "react-markdown";
import { FlowDiagramServer } from "@/components/learning/flow/FlowDiagramServer";
import { FlowDockServer } from "@/components/learning/flow/FlowDockServer";
import { cardHtmlId } from "@/components/learning/sceneTypes";
import { architectureViews } from "@/components/learning/architectureView";
import { InteractionProvider } from "@/components/learning/InteractionProvider";
import { RequirementHighlightTarget } from "@/components/learning/RequirementHighlightTarget";
import type { ArchitectureInteractionView } from "@/components/learning/sceneTypes";
import { FlowSnapshotServer } from "@/components/learning/flow/FlowSnapshotServer";
import { withoutFirstMermaid } from "@/components/learning/withoutFirstMermaid";
import remarkGfm from "remark-gfm";
import { CatalogBody, safeUrl } from "@/components/catalog/CatalogBody";
import { parseBlocks, untargetedSeniorities } from "@/components/catalog/blocks";
import { CurriculumNavigation } from "@/components/catalog/ItemNavigation";
import { RelationGroup } from "@/components/catalog/LessonRelated";
import { HintSequence } from "@/components/catalog/HintSequence";
import { StudyDisclosure } from "@/components/problem/StudyDisclosure";
import { RevealProvider } from "@/components/problem/RevealProvider";
import { LockedParts } from "@/components/catalog/LockedParts";
import { SummaryPlace } from "@/components/catalog/SummaryPlace";
import { PracticeFirstLine } from "@/components/practice/PracticeFirstLine";
import { ProblemPracticeEntryProvider } from "@/components/practice-workspace/ProblemEntryState";
import { ProblemHeader } from "@/components/catalog/ProblemHeader";
import { ProblemPreparation } from "@/components/catalog/ProblemPreparation";
import { AlternateTracks } from "@/components/catalog/TrackContext";
import { PageContainer, ReadingColumn } from "@/components/layout/PageContainer";
import { ProblemPracticeCard } from "@/components/practice/ProblemPracticeCard";
import { PracticeRailScroll } from "@/components/practice/PracticeRailScroll";
import { ReaderControls } from "@/components/prepare/reader/ReaderControls";
import { PremiumMark } from "@/components/catalog/EntryRow";
import type { ItemNavigationCore } from "@/lib/catalog/navigation";
import { BRANCHES_LABEL, DIMENSION_LABEL, WITHHELD_NOTE, untargetedLine } from "@/lib/catalog/positionCopy";
import { linkDisplay } from "@/lib/catalog/linkDisplay";
import { problemRelations, problemSectionHeading } from "@/lib/catalog/problem";
import { targetedSeniorities } from "@/lib/catalog/practiceEntry";
import { parseRequirementRows, type RequirementRow } from "@/lib/catalog/requirementRows";
import { parseScopeGroups, type ScopeGroups } from "@/lib/catalog/scopeGroups";
import { catalogHref, firstPartyPath } from "@/lib/catalog/routes";
import { inlineMathSource, protectInlineMath } from "@/lib/perf/markdownTree";
import { InlineMath } from "@/components/mdx/InlineMath";
import { CANONICAL_POSITIONS, composeStudyChapters, problemSummary, type StudyChapter, type StudyGroup } from "@/lib/catalog/studyChapters";
import { buildDepthPlan, type DepthRow } from "@/lib/reader/depthPlan";
import { DEPTH_LABELS } from "@/lib/reader/depth";
import { depthOfSection } from "@/lib/reader/depth";
import type { CatalogItem, CatalogLockedParts, CatalogSection } from "@/lib/catalog/types";
import { practiceEnabled } from "@/lib/practice-flag";
import { prepApiUrl, prepEnabled } from "@/lib/prep-flag";
import { cn } from "@/lib/utils";

const READING = { headings: [] } as const;
const EYEBROW = "m-0 text-xs font-bold tracking-[0.08em] text-muted-foreground uppercase";
const PART_WITHHELD = "Some material in this part is included with full access.";

function sameHeading(left: string | null, right: string): boolean {
   return left?.trim().toLowerCase() === right.trim().toLowerCase();
}

/** A section's one-hop link line, when the released payload supports it (§6.5); a withheld target never names that target. */
function LinkLine({ section, released }: { section: CatalogSection; released: readonly CatalogSection[] }) {
   const { text, withheld } = linkDisplay(section, released);
   if (!text) return null;
   return (
      <p className="mt-1 mb-2 flex flex-wrap items-center gap-2 text-supporting text-muted-foreground">
         {withheld ? <PremiumMark /> : null}
         <span>{text}</span>
      </p>
   );
}

function DimensionLine({ section }: { section: CatalogSection }) {
   const dimension = (section.type === "follow_ups" || section.type === "rubric_dimension") && section.dimension ? DIMENSION_LABEL.get(section.dimension) : undefined;
   if (!dimension) return null;
   return (
      <p className="mt-1 mb-2 text-supporting text-muted-foreground">
         <span className="sr-only">Dimension: </span>
         {dimension}
      </p>
   );
}

function SectionNote({ section, released }: { section: CatalogSection; released: readonly CatalogSection[] }) {
   return (
      <>
         <LinkLine section={section} released={released} />
         <DimensionLine section={section} />
      </>
   );
}

function StudyHints({ hints, where, reference, explain = false, stayOnDeployment }: { hints: readonly CatalogSection[]; where: string; reference: boolean; explain?: boolean; stayOnDeployment: boolean }) {
   if (hints.length === 0) return null;
   // RD-1 §2: the sequence is one closed block per chapter at the deepest depth of its hints — Reference by type
   // unless the server says otherwise. The part anchor is the first hint, whose own section carries the id inside.
   const depth = hints.reduce<ReturnType<typeof depthOfSection>>((deepest, hint) => {
      const here = depthOfSection(hint);
      return here === "reference" || deepest === "reference" ? "reference" : here === "depth" || deepest === "depth" ? "depth" : "essentials";
   }, "essentials");
   return (
      <div className="mt-6" data-depth={depth} data-depth-part={hints[0].id}>
         <HintSequence hints={hints} where={where} reference={reference} explain={explain} body={(hint) => <SectionBody section={hint} stayOnDeployment={stayOnDeployment} headingOffset={3} />} />
      </div>
   );
}

function UnitHints({ group, section, stayOnDeployment }: { group: StudyGroup; section: CatalogSection; stayOnDeployment: boolean }) {
   const hints = group.unitHints?.get(section.id);
   if (!hints) return null;
   // The closing line may point to "the reference" only when the unit's own material is actually closed behind a disclosure.
   return <StudyHints hints={hints} where={problemSectionHeading(section) ?? "this section"} reference={group.presentation === "disclosures"} explain={group.explainUnit === section.id} stayOnDeployment={stayOnDeployment} />;
}

function UntargetedSeniorities({ section }: { section: CatalogSection }) {
   const missing = section.body.format === "markdown@1" ? untargetedSeniorities(parseBlocks(section.body.text)) : [];
   return missing.map((seniority) => (
      <p key={seniority} data-untargeted={seniority} className="mt-4 mb-0 text-body text-pretty text-muted-foreground">
         {untargetedLine(seniority)}
      </p>
   ));
}

const INLINE_LINK_STYLE = "text-primary underline underline-offset-4 decoration-primary/40 transition-micro hover:decoration-primary";

/** An inline catalog/external link inside a requirement row: the same destinations as body markdown, without the lesson-only knowledge panel. */
function RowLink({ node, href, children, stayOnDeployment }: ComponentPropsWithoutRef<"a"> & ExtraProps & { stayOnDeployment: boolean }) {
   void node;
   if (!href) return <span>{children}</span>;
   // As in body markdown: a first-party absolute link stays on this deployment inside a preview.
   const internal = href.startsWith("ref:") ? catalogHref(href.slice(4)) : stayOnDeployment ? firstPartyPath(href) : null;
   if (internal) {
      return (
         <Link href={internal} prefetch={false} className={INLINE_LINK_STYLE}>
            {children}
         </Link>
      );
   }
   if (href.startsWith("#")) return <a href={href} className={INLINE_LINK_STYLE}>{children}</a>;
   return <a href={href} className={INLINE_LINK_STYLE} target="_blank" rel="noopener noreferrer">{children}</a>;
}

/** Inline code inside a requirement row, with the same inline-math convention as body markdown. */
function RowCode({ node, className, children, ...props }: ComponentPropsWithoutRef<"code"> & ExtraProps) {
   void node;
   const text = Children.toArray(children).join("");
   const math = inlineMathSource(text);
   if (!className && math !== null) return <InlineMath source={math} />;
   return (
      <code className={className ?? "rounded-sm bg-code-surface px-1.5 py-0.5 font-mono text-[0.875em]"} {...props}>
         {children}
      </code>
   );
}

/**
 * Rows are inline content by construction: in the authored source the row text sits in the middle of its line, where
 * Markdown can never start a block. Extraction moves it to the start of the input, so block constructs must be
 * disabled — otherwise a body beginning with `>`, `#` or a list marker would silently become a quote, heading or list
 * and swallow its first character. Inline constructs (code, emphasis, links, inline math) are unaffected.
 * `sharedParse` is deliberately absent: it replaces the parser wholesale, which would discard this configuration;
 * a row is one line, so its fresh parse is cheap and `protectInlineMath` keeps the inline-math convention identical.
 */
function remarkInlineOnly(this: import("unified").Processor) {
   const data = this.data() as { micromarkExtensions?: unknown[] };
   const extensions = (data.micromarkExtensions ??= []);
   extensions.push({ disable: { null: ["blockQuote", "headingAtx", "codeFenced", "codeIndented", "htmlFlow", "list", "setextUnderline", "thematicBreak", "definition"] } });
}

/** A row's one line of text is inline Markdown: converted requirements carry inline code, links and emphasis (integrator correction on frontend#201). */
function RowMarkdown({ text, stayOnDeployment }: { text: string; stayOnDeployment: boolean }) {
   return (
      <ReactMarkdown
         remarkPlugins={[remarkGfm, remarkInlineOnly]}
         components={{
            p: ({ node, children }) => {
               void node;
               return <>{children}</>;
            },
            a: (props) => <RowLink {...props} stayOnDeployment={stayOnDeployment} />,
            code: RowCode,
         }}
         urlTransform={safeUrl}
         skipHtml
      >
         {protectInlineMath(text)}
      </ReactMarkdown>
   );
}

/**
 * The in-scope and out-of-scope chips of a converted scope section (FE-3R §3 item 2). Two labelled groups rather than
 * one mixed row: the prototype marks exclusions only by strike-through, which a screen reader never announces, so the
 * group label carries the meaning and the strike stays a visual reinforcement. Items are inline markdown like rows.
 */
function ScopeChips({ groups, stayOnDeployment }: { groups: ScopeGroups; stayOnDeployment: boolean }) {
   const renderGroup = (label: string, items: readonly string[], excluded: boolean) => (
      <div>
         <p className="m-0 mb-1.5 text-supporting font-semibold text-muted-foreground">{label}</p>
         <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0">
            {items.map((item) => (
               <li
                  key={item}
                  className={cn(
                     "rounded-full bg-surface px-2.5 py-1 text-supporting",
                     excluded ? "text-muted-foreground line-through" : undefined,
                  )}
               >
                  <RowMarkdown text={item} stayOnDeployment={stayOnDeployment} />
               </li>
            ))}
         </ul>
      </div>
   );
   return (
      <div className="mt-2 space-y-3">
         {renderGroup("In scope", groups.inScope, false)}
         {renderGroup("Out of scope", groups.outOfScope, true)}
      </div>
   );
}

/**
 * One structured requirement row (FE-3R §3 item 3): its ID and text, plus the requirement-to-component highlight
 * target (FE-3R §3 item 2) when the interaction payload carries this requirement and the capability is served.
 * Concept links wait for the concept_ref rendering decision; the trace matrix derives from the same map.
 */
function RequirementRows({ rows, stayOnDeployment, interactionView }: { rows: readonly RequirementRow[]; stayOnDeployment: boolean; interactionView: ArchitectureInteractionView | null }) {
   const traceable = new Map((interactionView?.capabilities.requirement_highlighting ? interactionView.requirement_map : null)?.map((row) => [row.requirement_id, row]) ?? []);
   return (
      <ul className="m-0 mt-2 list-none space-y-4 p-0">
         {rows.map((row) => {
            const trace = traceable.get(row.id);
            return (
               <li key={row.id} className="flex items-start gap-3">
                  <span className="mt-0.5 shrink-0 rounded-sm border border-border bg-code-surface px-1.5 py-0.5 font-mono text-xs font-semibold text-muted-foreground">{row.id}</span>
                  <div className="min-w-0">
                     <p className="m-0 text-body text-pretty">
                        <strong className="font-semibold">
                           <RowMarkdown text={row.title} stayOnDeployment={stayOnDeployment} />.
                        </strong>{" "}
                        <RowMarkdown text={row.body} stayOnDeployment={stayOnDeployment} />
                     </p>
                     {trace ? <RequirementHighlightTarget row={trace} /> : null}
                  </div>
               </li>
            );
         })}
      </ul>
   );
}

/** The build-up view's requirement texts (RD-1 §4): the bold short title and the sentence of every
    functional and non-functional requirement row, keyed by id — the step titles and bodies of the derivation. */
function requirementTexts(sections: readonly CatalogSection[]): Map<string, { title: string | null; sentence: string }> {
   const texts = new Map<string, { title: string | null; sentence: string }>();
   for (const section of sections) {
      if (section.body.format !== "markdown@1") continue;
      if (section.type !== "functional_requirements" && section.type !== "non_functional_requirements") continue;
      for (const row of parseRequirementRows(section.body.text) ?? []) {
         if (!texts.has(row.id)) texts.set(row.id, { title: row.title || null, sentence: row.body });
      }
   }
   return texts;
}

function SectionBody({ section, stayOnDeployment, headingOffset, interactionView = null }: { section: CatalogSection; stayOnDeployment: boolean; headingOffset: 2 | 3 | 4; interactionView?: ArchitectureInteractionView | null }) {
   const rows = section.body.format === "markdown@1" && (section.type === "functional_requirements" || section.type === "non_functional_requirements") ? parseRequirementRows(section.body.text) : null;
   if (rows) return <RequirementRows rows={rows} stayOnDeployment={stayOnDeployment} interactionView={interactionView} />;
   const scope = section.body.format === "markdown@1" && section.type === "scope_clarification" ? parseScopeGroups(section.body.text) : null;
   if (scope) {
      return (
         <>
            <ScopeChips groups={scope} stayOnDeployment={stayOnDeployment} />
            {scope.rest ? <CatalogBody body={{ format: "markdown@1", text: scope.rest }} stayOnDeployment={stayOnDeployment} reading={READING} headingOffset={headingOffset} /> : null}
         </>
      );
   }
   return (
      <>
         <CatalogBody body={section.body} stayOnDeployment={stayOnDeployment} reading={READING} headingOffset={headingOffset} />
         {section.type === "level_expectations" ? <UntargetedSeniorities section={section} /> : null}
      </>
   );
}

function visibleHeadingText(section: CatalogSection, chapter: StudyChapter, group: StudyGroup): string | null {
   const text = problemSectionHeading(section);
   if (!text) return null;
   if (group.title && sameHeading(text, group.title)) return null;
   if (!group.title && group.sections.length === 1 && sameHeading(text, chapter.title)) return null;
   return text;
}

function SectionHeading({ text, level }: { text: string | null; level: 3 | 4 }) {
   if (!text) return null;
   return level === 4 ? (
      <h4 className="m-0 mt-6 mb-3 text-body font-semibold text-balance">{text}</h4>
   ) : (
      <h3 className="m-0 mt-8 mb-4 text-subsection text-balance first:mt-0">{text}</h3>
   );
}

/** The band tag a row carries (RD-1 §3): neutral grey, never gold — gold is Premium's. */
const ROW_TAG: Record<DepthRow["band"], string> = { depth: "+ Depth", reference: "+ Ref" };

/**
 * One dashed row for a run of hidden parts or chapters (RD-1 §3, integrator 8126617936): server-rendered exactly
 * where the run stands, static because hiding never reorders. The stylesheet alone decides whether the row shows
 * at the current depth, so the first paint is exact and nothing moves at mount; the Show button is inert without
 * the controller, which is exactly the no-JavaScript case where nothing hides and no row is needed. The bottom
 * margin is the row's own, directly — the chapter break after a run stays readable without a sibling selector.
 */
function DepthRowView({ row }: { row: DepthRow }) {
   return (
      <div data-depth-row={row.band} className="mt-8 mb-6 rounded-md border border-dashed border-border px-4 py-3 text-supporting text-muted-foreground">
         <span className="mr-2 inline-block whitespace-nowrap rounded-sm border border-border px-1.5 py-0.5 text-xs font-semibold text-muted-foreground">{ROW_TAG[row.band]}</span>
         <span aria-hidden="true" className="line-clamp-2 md:line-clamp-none md:inline">
            {row.titles.join(" · ")}
         </span>
         <span className="sr-only">{row.titles.join(" · ")}</span>
         <span className="ml-2">
            {row.count} {row.scope === "chapter" ? (row.count === 1 ? "chapter" : "chapters") : row.count === 1 ? "part" : "parts"} hidden, about {row.words} words
         </span>
         <button
            type="button"
            data-depth-show={row.band}
            data-depth-reveal={row.revealId}
            className="ml-3 inline-flex min-h-11 cursor-pointer items-center rounded-md px-2 font-medium text-foreground underline underline-offset-4 md:min-h-9"
         >
            Show {DEPTH_LABELS[row.band]}
         </button>
      </div>
   );
}

function OpenGroup({ chapter, group, stayOnDeployment, released, spaced = true, interactionView = null, rowsBefore }: { chapter: StudyChapter; group: StudyGroup; stayOnDeployment: boolean; released: readonly CatalogSection[]; spaced?: boolean; interactionView?: ArchitectureInteractionView | null; rowsBefore?: ReadonlyMap<string, DepthRow> }) {
   return (
      <div className={spaced ? "mt-8 first:mt-0" : undefined}>
         {group.title ? <h3 className="m-0 mb-4 text-subsection text-balance">{group.title}</h3> : null}
         {group.sections.map((section) => {
            const text = visibleHeadingText(section, chapter, group);
            const level = group.title ? 4 : 3;
            const bodyOffset = group.title ? (text ? 4 : 3) : text ? 3 : 2;
            const enhances = Boolean(interactionView?.capabilities.static_diagram && interactionView.scene && section.type === "high_level_design");
            const enhancedSection = enhances && section.body.format === "markdown@1" ? { ...section, body: { ...section.body, text: withoutFirstMermaid(section.body.text) } } : section;
                        return (
               <div key={section.id}>
                  {rowsBefore?.has(section.id) ? <DepthRowView row={rowsBefore.get(section.id)!} /> : null}
                  <div id={section.id} className="mt-8 scroll-mt-48 first:mt-0" data-depth={depthOfSection(section)} data-depth-part={section.id}>
                  <SectionHeading text={text} level={level} />
                  <SectionNote section={section} released={released} />
                  <UnitHints group={group} section={section} stayOnDeployment={stayOnDeployment} />
                  <SectionBody section={enhancedSection} stayOnDeployment={stayOnDeployment} headingOffset={bodyOffset} interactionView={interactionView} />
                  {enhances ? (
                     // The approved design order in High-level design: prose, then the flow diagram (RD-1 §6b —
                     // the owner-approved replacement of the lane-canvas card). The first Mermaid fence — the static
                     // fallback — is suppressed exactly here because the enhancement carries the same figure;
                     // without a valid payload nothing changes at all.
                     <FlowDiagramServer view={interactionView!} requirementTexts={requirementTexts(released)} />
                  ) : null}
                  </div>
               </div>
            );
         })}
      </div>
   );
}

function DisclosureGroup({ group, stayOnDeployment, released, rowsBefore }: { group: StudyGroup; stayOnDeployment: boolean; released: readonly CatalogSection[]; rowsBefore?: ReadonlyMap<string, DepthRow> }) {
   const renderDisclosure = (section: CatalogSection, nested = false) => {
      const branches = nested ? undefined : group.branches?.get(section.id);
      return (
         <div key={section.id} className={nested ? "mt-4" : undefined} data-depth={depthOfSection(section)} data-depth-part={nested ? undefined : section.id}>
            <UnitHints group={group} section={section} stayOnDeployment={stayOnDeployment} />
            <StudyDisclosure id={section.id} title={problemSectionHeading(section) ?? "Additional detail"} before={<SectionNote section={section} released={released} />} level={nested ? 4 : 3}>
               <SectionBody section={section} stayOnDeployment={stayOnDeployment} headingOffset={nested ? 4 : 3} />
               {branches ? (
                  <div className="mt-6">
                     <h4 className="m-0 mb-3 text-body font-semibold text-balance">{BRANCHES_LABEL}</h4>
                     {branches.map((branch) => renderDisclosure(branch, true))}
                  </div>
               ) : null}
            </StudyDisclosure>
         </div>
      );
   };
   return (
      <div className="mt-8 divide-y divide-border border-y border-border first:mt-0">
         {group.title ? <p className={cn(EYEBROW, "py-4")}>{group.title}</p> : null}
         {group.sections.map((section) => (
            <div key={section.id}>
               {rowsBefore?.has(section.id) ? <DepthRowView row={rowsBefore.get(section.id)!} /> : null}
               {renderDisclosure(section)}
            </div>
         ))}
      </div>
   );
}

/**
 * Where a contract `section_focus` key opens in the Study reader (FE-3R §3 item 5): the snapshot sits at the start of
 * the chapter covering that logical section. `low_level_design` rides the design position because the Level-0 chapter
 * structure does not separate high- and low-level design into chapters; the snapshot still names its own components,
 * and High-level design intentionally has none because the architecture card is there.
 */
const SNAPSHOT_CHAPTERS: Readonly<Record<string, readonly string[]>> = {
   problem_statement: ["study-problem"],
   requirements: ["study-requirements"],
   high_level_design: ["study-high-level-design", "study-design"],
   low_level_design: ["study-low-level-design", "study-design"],
   trade_offs: ["study-trade-offs", "study-depth"],
};

function Chapter({ chapter, index, stayOnDeployment, released, interactionView = null, lockedParts = [], band = "essentials", rowsBefore }: { chapter: StudyChapter; index: number; stayOnDeployment: boolean; released: readonly CatalogSection[]; interactionView?: ArchitectureInteractionView | null; lockedParts?: readonly CatalogLockedParts[]; band?: "essentials" | "depth" | "reference"; rowsBefore?: ReadonlyMap<string, DepthRow> }) {
   const snapshots =
      interactionView?.capabilities.static_diagram && interactionView.scene && interactionView.section_focus
         ? Object.entries(interactionView.section_focus).filter(([key]) => SNAPSHOT_CHAPTERS[key]?.includes(chapter.id))
         : [];
   const heading = `${chapter.id}-heading`;
   const functional = chapter.groups.find((group) => group.key === "functional" && group.presentation === "sections" && group.sections.length > 0);
   const nonFunctional = chapter.groups.find((group) => group.key === "non-functional" && group.presentation === "sections" && group.sections.length > 0);
   const requirementsPair = functional && nonFunctional ? ([functional, nonFunctional] as const) : null;
   return (
      <section id={chapter.id} aria-labelledby={heading} className="mt-16 scroll-mt-48 first:mt-0" {...(band !== "essentials" ? { "data-depth": band } : {})}>
         <p className={EYEBROW}>Section {index}</p>
         <h2 id={heading} className="m-0 mt-2 text-section text-balance">
            {chapter.title}
         </h2>
         {interactionView?.scene
            ? snapshots.map(([key, focus]) => <FlowSnapshotServer key={key} view={interactionView} focus={focus} walkthroughHref={`#${cardHtmlId(interactionView)}`} />)
            : null}
         {lockedParts.length > 0 ? <LockedParts entries={lockedParts} /> : chapter.withheld ? (
            <p role="note" className="mt-4 mb-0 rounded-lg bg-surface p-4 text-supporting text-muted-foreground">
               {PART_WITHHELD}
            </p>
         ) : null}
         <div className="mt-8">
            {chapter.groups.flatMap((group) => {
               if (group.key === "non-functional" && requirementsPair) return [];
               if (group.key === "functional" && requirementsPair) {
                  // FE-3R §3 item 3: functional and non-functional sit side by side from 1180 px, stacked below it.
                  return [
                     <div key="requirements-columns" className="mt-8 first:mt-0 min-[1180px]:grid min-[1180px]:grid-cols-2 min-[1180px]:gap-x-10">
                        <OpenGroup chapter={chapter} group={requirementsPair[0]} stayOnDeployment={stayOnDeployment} released={released} spaced={false} interactionView={interactionView} rowsBefore={rowsBefore} />
                        <div className="mt-8 min-[1180px]:mt-0">
                           <OpenGroup chapter={chapter} group={requirementsPair[1]} stayOnDeployment={stayOnDeployment} released={released} spaced={false} interactionView={interactionView} rowsBefore={rowsBefore} />
                        </div>
                     </div>,
                  ];
               }
               return [
                  group.presentation === "hints" ? (
                     // A stage-level sequence's chapter reads open in Study, or its target is withheld: never point to a closed reference.
                     <StudyHints
                        key={group.key}
                        hints={group.sections}
                        where={chapter.title}
                        reference={false}
                        explain={group.explain}
                        stayOnDeployment={stayOnDeployment}
                     />
                  ) : group.presentation === "disclosures" ? (
                     <DisclosureGroup key={group.key} group={group} stayOnDeployment={stayOnDeployment} released={released} rowsBefore={rowsBefore} />
                  ) : (
                     <OpenGroup key={group.key} chapter={chapter} group={group} stayOnDeployment={stayOnDeployment} released={released} interactionView={interactionView} rowsBefore={rowsBefore} />
                  ),
               ];
            })}
         </div>
      </section>
   );
}

function SectionLinks({ chapters }: { chapters: readonly StudyChapter[] }) {
   if (chapters.length < 2) return null;
   return (
      <nav aria-label="Worked design sections" className="sticky top-30 z-30 -mx-4 mt-10 border-y border-border bg-background/95 px-4 backdrop-blur-sm md:-mx-6 md:px-6">
         <div className="flex items-center gap-2 overflow-x-auto py-2">
            <span aria-current="page" className="flex min-h-11 shrink-0 items-center rounded-full bg-[var(--track-tint,var(--muted))] px-3 text-supporting font-semibold text-[var(--track-ink,var(--foreground))]">
               Study design
            </span>
            {chapters.map((chapter, index) => (
               <a
                  key={chapter.id}
                  href={`#${chapter.id}`}
                  className="flex min-h-11 shrink-0 items-center rounded-full px-3 text-supporting whitespace-nowrap text-muted-foreground no-underline transition-micro hover:bg-muted hover:text-foreground"
               >
                  {index + 1}. {chapter.title}
               </a>
            ))}
         </div>
      </nav>
   );
}

function PracticeHandoff() {
   const practice = practiceEnabled();
   return (
      <section aria-label="Study and practice" className="mt-8 rounded-lg border border-border bg-surface p-4 md:p-5">
         <p className={EYEBROW}>Study design</p>
         <p className="mt-2 mb-0 max-w-reading text-body text-pretty text-muted-foreground">
            Read the worked design here.
            {practice ? " Practice starts from the card beside the title, in the separate interview workspace; its prompt stays free of hints and review material until you ask or submit." : ""}
         </p>
      </section>
   );
}

function RelatedRead({ children }: { children: ReactNode }) {
   return <div className="mt-16 space-y-12 empty:hidden">{children}</div>;
}

/**
 * The Level-0 worked-design Study reader: one reading column, numbered static chapters, native disclosures for deep dives
 * and transitional review material, and a handoff to the separate Practice workspace. It renders only sections the API released to this caller. The
 * interactive architecture card, requirement-component traceability, executable quiz, depth filtering, provenance and
 * minutes are absent because no released contract supplies them yet; nothing here fabricates them.
 */
export function WorkedDesignReader({ item, navigation, stayOnDeployment }: { item: CatalogItem; navigation: ItemNavigationCore | null; stayOnDeployment: boolean }) {
   const chapters = composeStudyChapters(item);
   // The depth plan rows render in place (RD-1 §3): the same derivation the bar's control reads, deterministic
   // from the same chapters, so the server HTML carries every row and the first paint never moves.
   const depthPlan = buildDepthPlan(chapters, new Set((item.locked_parts ?? []).map((entry) => entry.spine_position).filter((position): position is string => position !== null)));
   const rowsBeforePart = new Map(depthPlan.rows.filter((row) => row.scope === "parts" && row.beforePartId).map((row) => [row.beforePartId!, row]));
   const rowsBeforeChapter = new Map(depthPlan.rows.filter((row) => row.scope === "chapter" && row.beforeChapterId).map((row) => [row.beforeChapterId!, row]));
   const summarySection = problemSummary(item.sections);
   const related = navigation ? problemRelations(navigation.relations, item.id) : null;
   // X-3 locked-part disclosure (R-04): entries sit at the chapter of their spine position; an entry whose position
   // composes no chapter — a fully locked review surface — renders at the top, named by its position.
   // Entries at positions this reader does not yet know — the four Low-Level Design positions backend#295 adds —
   // are dropped for now rather than disclosed at a place the reader cannot understand; they arrive with the
   // Low-Level Design reader (integrator, 8087467208). A Problem entry always carries its position (contract §2.2:
   // null belongs to Knowledge, which has no spine), so no null check belongs here.
   const lockedParts = (item.locked_parts ?? []).filter((entry) => (CANONICAL_POSITIONS as readonly unknown[]).includes(entry.spine_position));
   const chapterPositions = new Set(chapters.map((studyChapter) => studyChapter.position));
   const unplacedLocked = lockedParts.filter((entry) => entry.spine_position === null || !chapterPositions.has(entry.spine_position));
   // The served interaction payload, defensively narrowed: anything unrecognized renders exactly as Level 0.
   // The transport is an array (contract v0 §15); a Problem carries at most one element.
   const view = architectureViews(item.educational_interactions)[0] ?? null;

   const tree = (
      <RevealProvider>
      <ProblemPracticeEntryProvider>

         <PageContainer as="main" className="py-10 md:py-14">
            {/* The practice entry is the sticky card at the top of the right column from 1024 px, and sits under the
                title below it (N4): one grid, the rail spanning the header and body rows, so the same card serves both. */}
            <div data-practice-grid="" className="lg:grid lg:grid-cols-[minmax(0,1fr)_18rem] lg:grid-rows-[auto_1fr] lg:gap-x-10">
            <ReadingColumn className="lg:col-start-1 lg:row-start-1">
            <ProblemHeader meta={item} placement={navigation?.home} />
            {prepEnabled() ? <ReaderControls key={item.id} contentId={item.id} apiUrl={prepApiUrl()} /> : null}
            {/* The closed summary place (RD-1): the worked answer in short at the top of the Problem, released
                or absent by the ordinary access rules — a withheld summary never renders here. */}
            {summarySection ? (
               <>
                  {/* The Practice-first line (RD-1 §6.2): title, then the nudge, then the summary, then Chapter 1. */}
                  <PracticeFirstLine contentId={item.id} seniorities={targetedSeniorities(item)} access={item.access} />
                  <SummaryPlace section={summarySection} stayOnDeployment={stayOnDeployment} seniorities={targetedSeniorities(item)} access={item.access} />
               </>
            ) : null}
            </ReadingColumn>
            <aside aria-label="Practice" data-practice-rail="" className="mt-8 lg:col-start-2 lg:row-start-1 lg:row-span-2 lg:mt-0">
               <PracticeRailScroll>
                  <ProblemPracticeCard key={`practice-${item.id}`} contentId={item.id} apiUrl={prepApiUrl()} seniorities={targetedSeniorities(item)} access={item.access} />
               </PracticeRailScroll>
            </aside>
            <ReadingColumn className="lg:col-start-1 lg:row-start-2">
            <PracticeHandoff />
            {/* The plain note only carries the page when no locked-part block renders — otherwise it repeats what
                the disclosure says better, directly above it (design lane, 8088651075); it stays for a backend that
                predates the field, and unchanged on Problems without entries. */}
            {item.sections_withheld && lockedParts.length === 0 ? (
               <p role="note" className="mt-8 mb-0 rounded-lg bg-surface p-4 text-supporting text-muted-foreground">
                  {WITHHELD_NOTE}
               </p>
            ) : null}
            {unplacedLocked.length > 0 ? <LockedParts entries={unplacedLocked} withPositionNames /> : null}
            {related ? <ProblemPreparation groups={related.preparation} /> : null}
            <SectionLinks chapters={chapters} />
            <div className="mt-14">
               {item.body ? (
                  <section aria-labelledby="study-overview-heading" className="mb-16">
                     <h2 id="study-overview-heading" className="m-0 mb-6 text-section text-balance">
                        Overview
                     </h2>
                     <CatalogBody body={item.body} stayOnDeployment={stayOnDeployment} />
                  </section>
               ) : null}
               {chapters.map((chapter, index) => {
                  // One disclosure renders once, at the first chapter of its position: design composes a high-level and
                  // a low-level chapter sharing one spine position, and the entry must not duplicate across them.
                  const firstOfPosition = chapters.find((candidate) => candidate.position === chapter.position) === chapter;
                  const planChapter = depthPlan.chapters.find((candidate) => candidate.id === chapter.id);
                  return (
                     <div key={chapter.id}>
                        {rowsBeforeChapter.has(chapter.id) ? <DepthRowView row={rowsBeforeChapter.get(chapter.id)!} /> : null}
                        <Chapter chapter={chapter} index={index + 1} stayOnDeployment={stayOnDeployment} released={item.sections} interactionView={view} lockedParts={firstOfPosition ? lockedParts.filter((entry) => entry.spine_position === chapter.position) : []} band={planChapter?.band ?? "essentials"} rowsBefore={rowsBeforePart} />
                     </div>
                  );
               })}
            </div>
            {related ? (
               <RelatedRead>
                  <RelationGroup id="problem_related_knowledge" label="Related Knowledge" rows={related.knowledge} withSummary />
                  <RelationGroup id="problem_related_problems" label="Related Problems" rows={related.problems} />
                  <RelationGroup id="problem_related_lessons" label="Related Lessons" rows={related.lessons} withSummary />
               </RelatedRead>
            ) : null}
            {navigation ? (
               <div className="mt-16 space-y-12 border-t border-border pt-10 empty:hidden">
                  <CurriculumNavigation navigation={navigation} reading outlineClassName={navigation.home ? "lg:hidden" : undefined} />
                  <AlternateTracks placements={navigation.alternates} />
               </div>
            ) : null}
            </ReadingColumn>
            </div>
         </PageContainer>
      </ProblemPracticeEntryProvider>
      </RevealProvider>
   );

   return view ? (
      <InteractionProvider view={view}>
         {tree}
         <FlowDockServer view={view} />
      </InteractionProvider>
   ) : (
      tree
   );
}
