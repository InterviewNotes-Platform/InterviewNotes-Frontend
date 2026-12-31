import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * P9-T06 reader and privacy invariants (P9-AC-22.1, spec §9 Privacy): practice foundations write nothing in the browser
 * except the owner-approved tab-local AI resume state of section D (unresolved idempotent operations and drafts).
 * They touch no reader, link nothing that prefetches, and add no editor library. Source scans, because the code that would
 * break them does not exist yet to be run: they are what keeps T13 to T15 inside the same lines until they say otherwise.
 */

const SRC = join(__dirname, "../..");
const ROOT = join(SRC, "..");

function walk(dir: string): string[] {
   return readdirSync(dir).flatMap((name) => {
      const path = join(dir, name);
      return statSync(path).isDirectory() ? walk(path) : [path];
   });
}

const production = [
   ...walk(join(SRC, "lib/practice-workspace")),
   ...walk(join(SRC, "lib/practice/pasteback")),
   ...walk(join(SRC, "components/practice-workspace")),
   ...walk(join(SRC, "lib/practice-graph")),
   ...walk(join(SRC, "components/practice-graph")),
   ...walk(join(SRC, "app/practice/attempts")),
   ...walk(join(SRC, "app/practice/history")),
   join(SRC, "lib/practice-flag.ts"),
].filter((path) => /\.(ts|tsx)$/.test(path) && !/\.test\.(ts|tsx)$/.test(path));

const text = (path: string) => readFileSync(path, "utf8");
const name = (path: string) => relative(SRC, path);

describe("practice foundations", () => {
   it("has code to scan", () => {
      expect(production.map(name).sort()).toEqual(
         [
            "app/practice/attempts/[id]/compare/[other]/page.tsx",
            "app/practice/attempts/[id]/compare/page.tsx",
            "app/practice/attempts/[id]/page.tsx",
            "app/practice/attempts/layout.tsx",
            "app/practice/history/layout.tsx",
            "app/practice/history/page.tsx",
            "components/practice-workspace/AiPracticePanel.tsx",
            "components/practice-workspace/AttemptReview.tsx",
            "components/practice-workspace/AttemptRoute.tsx",
            "components/practice-workspace/AttemptWorkspace.tsx",
            "components/practice-workspace/BaselineCanvas.tsx",
            "components/practice-workspace/BaselineView.tsx",
            "components/practice-workspace/BriefSection.tsx",
            "components/practice-workspace/ChangedConstraintSection.tsx",
            "components/practice-workspace/ConfirmDialog.tsx",
            "components/practice-workspace/EvaluationPanel.tsx",
            "components/practice-workspace/FinishDialog.tsx",
            "components/practice-workspace/MarginBoard.tsx",
            "components/practice-workspace/MarginBoardLoader.tsx",
            "components/practice-workspace/MarginCanvas.tsx",
            "components/practice-workspace/MarginPanel.tsx",
            "components/practice-workspace/PracticeDataControls.tsx",
            "components/practice-workspace/PracticeDataPrivacyControls.tsx",
            "components/practice-workspace/SelfReviewStep.tsx",
            "components/practice-workspace/reviewState.ts",
            "components/practice-workspace/useChangedConstraint.ts",
            "components/practice-workspace/useEvaluationBudget.ts",
            "components/practice-workspace/useFinish.ts",
            "components/practice-workspace/useFullscreenBoard.ts",
            "components/practice-workspace/useInterviewTimer.ts",
            "components/practice-workspace/useStartPractice.ts",
            "components/practice-workspace/HistoryRoute.tsx",
         "components/practice-workspace/InterviewClock.tsx",
            "components/practice-workspace/PracticeCard.tsx",
            "components/practice-workspace/ProblemEntryState.tsx",
            "components/practice-workspace/PracticeGate.tsx",
            "components/practice-workspace/PracticeUnavailable.tsx",
            "components/practice-workspace/PastebackCardLoader.tsx",
            "components/practice-workspace/PastebackShowcase.tsx",
            "components/practice-workspace/PromptBlocks.tsx",
            "components/practice-workspace/SaveTrouble.tsx",
            "components/practice-workspace/StageGuide.tsx",
            "components/practice-workspace/StageNav.tsx",
            "components/practice-workspace/StartPracticeDialog.tsx",
            "components/practice-workspace/practiceSession.ts",
            "components/practice-workspace/saveSummary.ts",
            "components/practice-workspace/useAttemptWorkspace.ts",
            "components/practice-workspace/useStageGuide.ts",
            "lib/practice-flag.ts",
            "lib/practice/pasteback/assemblePrompt.ts",
            "lib/practice/pasteback/deriveLinks.ts",
            "lib/practice/pasteback/lessonAccess.ts",
            "lib/practice/pasteback/parseEvaluation.ts",
            "lib/practice/pasteback/pastebackEnabled.ts",
            "lib/practice/pasteback/pastebackStorage.ts",
            "lib/practice-workspace/autosave.ts",
            "lib/practice-workspace/availability.ts",
            "lib/practice-workspace/aiRefusalCopy.ts",
            "lib/practice-workspace/aiResume.ts",
            "lib/practice-workspace/client.ts",
            "lib/practice-workspace/contract.ts",
            "lib/practice-workspace/exportFile.ts",
            "lib/practice-workspace/exportStream.ts",
            "lib/practice-workspace/fakeApi.ts",
            "lib/practice-workspace/fakeAttempts.ts",
            "lib/practice-workspace/guards.ts",
            "lib/practice-workspace/stageSave.ts",
            "lib/practice-workspace/stages.ts",
            "lib/practice-workspace/types.ts",
            "components/practice-graph/CanvasView.tsx",
            "components/practice-graph/CurvedEdge.tsx",
            "components/practice-graph/DiagramEditor.tsx",
            "components/practice-graph/DiagramEditorLoader.tsx",
            "components/practice-graph/DiagramTrouble.tsx",
            "components/practice-graph/ElementFields.tsx",
            "components/practice-graph/Inspector.tsx",
            "components/practice-graph/Outline.tsx",
            "components/practice-graph/shapes.tsx",
            "components/practice-graph/silhouette.tsx",
            "components/practice-graph/useGraphEditor.ts",
            "lib/practice-graph/canonical.ts",
            "lib/practice-graph/diagramSave.ts",
            "lib/practice-graph/fakeDiagram.ts",
            "lib/practice-graph/history.ts",
            "lib/practice-graph/ids.ts",
            "lib/practice-graph/layout.ts",
            "lib/practice-graph/model.ts",
            "lib/practice-graph/review.ts",
            "lib/practice-graph/routing.ts",
            "lib/practice-graph/text.ts",
            "lib/practice-graph/validate.ts",
            "lib/practice-graph/vocabulary.ts",
         ].sort()
      );
   });

   it.each(production)("%s keeps no learner state in the browser and no markup from text", (path) => {
      const source = text(path).replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, ""); // comments may name what is forbidden
      for (const forbidden of ["localStorage", "sessionStorage", "document.cookie", "indexedDB", "cookies(", "useSearchParams", "window.location", "history.pushState", "history.replaceState", "dangerouslySetInnerHTML", "innerHTML"]) {
         if (name(path) === "lib/practice-workspace/aiResume.ts" && forbidden === "sessionStorage") continue;
         // specs#444 (the approved paste-back format contract): the paste-back record is browser-local IndexedDB
         // by design — it never leaves the browser — partitioned per learner and attempt inside pastebackStorage only.
         if (name(path) === "lib/practice/pasteback/pastebackStorage.ts" && forbidden === "indexedDB") continue;
         expect(source, `${name(path)} uses ${forbidden}`).not.toContain(forbidden);
      }
      expect(source, `${name(path)} reads page searchParams`).not.toMatch(/[{,]\s*searchParams\b|searchParams\s*:\s*Promise/);
   });

   // T13 reuses the one leave guard of the prepare editor, as its task requires; nothing else of the reader, catalog or P7 is imported.
   // T15 (GAP-5): the history PAGE (server only) reads public Problem titles through the catalog's server-only list loader.
   const REUSED = new Set(["@/components/prepare/editor/useLeaveGuard"]);
   const PAGE_REUSE: Readonly<Record<string, string>> = { "app/practice/history/page.tsx": "@/lib/catalog/problems" };
   it.each(production)("%s imports no reader, catalog or P7 module", (path) => {
      const imports = [...text(path).matchAll(/from "([^"]+)"/g)].map((match) => match[1]).filter((from) => !REUSED.has(from) && PAGE_REUSE[name(path)] !== from);
      for (const from of imports) {
         expect(from, `${name(path)} imports ${from}`).not.toMatch(/^@\/(app\/_catalog|components\/(catalog|lesson|problem|reader|knowledge|prepare|practice)\/|lib\/(catalog|prep)\/)/);
      }
   });

   it.each(production.filter((path) => path.endsWith(".tsx")))("%s never prefetches a link", (path) => {
      const links = [...text(path).matchAll(/<Link\b[^>]*>/g)].map((match) => match[0]);
      for (const link of links) expect(link).toContain("prefetch={false}");
   });

   const FAKES = /fake(Api|Attempts|Diagram)\.ts$/;
   it("keeps the fake API and the fake attempt and diagram services out of production code", () => {
      for (const path of production.filter((candidate) => !FAKES.test(candidate))) {
         expect(text(path), name(path)).not.toMatch(/fakeApi|fakeAttempts|fakeDiagram|createFakePracticeApi|installFakeAttempts|installFakeDiagram/);
      }
   });

   it("reaches the fakes from tests only: no non-test file under src imports them", () => {
      const offenders = walk(SRC)
         .filter((path) => /\.(ts|tsx)$/.test(path) && !/\.test\.(ts|tsx)$/.test(path) && !FAKES.test(path))
         .filter((path) => /from "[^"]*fake(Api|Attempts|Diagram)"/.test(text(path)));
      expect(offenders.map(name)).toEqual([]);
   });

   // T14 (P9-AC-10.2, the owner's T03 decision): one exact React Flow version, imported only by the editor, reached only by a dynamic import.
   it("pins React Flow exactly and imports it only inside the editor, which is reached only by a dynamic import", () => {
      const manifest = JSON.parse(text(join(ROOT, "package.json"))) as { dependencies?: Record<string, string>; devDependencies?: Record<string, string> };
      const deps = { ...manifest.dependencies, ...manifest.devDependencies };
      expect(Object.keys(deps).filter((dependency) => /reactflow|xyflow/i.test(dependency))).toEqual(["@xyflow/react"]);
      expect(deps["@xyflow/react"]).toBe("13.0.3");
      const importers = walk(SRC)
         .filter((path) => /\.(ts|tsx)$/.test(path))
         .filter((path) => /from "@xyflow\/|import\("@xyflow\/|@xyflow\/react\/dist/.test(text(path)))
         .map(name)
         .sort();
      expect(importers).toEqual([
         "components/practice-graph/CanvasView.tsx",
         "components/practice-graph/CurvedEdge.tsx",
         "components/practice-graph/DiagramEditor.tsx",
         "components/practice-graph/shapes.tsx",
         "components/practice-workspace/BaselineCanvas.tsx",
         "components/practice-workspace/MarginCanvas.tsx",
      ]);
      const editorModules = /from "@\/components\/practice-graph\/(DiagramEditor|CanvasView|CurvedEdge|shapes|Inspector|Outline|ElementFields|DiagramTrouble|useGraphEditor)"/;
      // The margin cluster composes the editor surface; it is part of the lazy chunk because only MarginBoardLoader reaches it,
      // and the loader is a dynamic import. The memory editor is likewise one lazy chunk reached only through MemoryBoard's
      // dynamic import. Inside each board the canvas is split further: MarginCanvas alone carries React Flow, reached only by a
      // dynamic import, so the margin's chrome loads without it. Nothing else may import the editor modules or these clusters.
      const MARGIN_CLUSTER = ["components/practice-workspace/MarginBoard.tsx", "components/practice-workspace/MarginCanvas.tsx", "components/practice-workspace/MarginPanel.tsx"];
      // The before view follows the same split: BaselineView is the xyflow-free shell and BaselineCanvas alone carries React Flow into its own dynamic chunk.
      const BASELINE_CLUSTER = ["components/practice-workspace/BaselineCanvas.tsx", "components/practice-workspace/BaselineView.tsx"];
      const MEMORY_CLUSTER = ["components/memory-diagrams/MemoryEditorInner.tsx", "components/memory-diagrams/MemoryMargin.tsx"];
      const outside = walk(SRC).filter(
         (path) => /\.(ts|tsx)$/.test(path) && !path.includes("/practice-graph/") && !MARGIN_CLUSTER.includes(name(path)) && !BASELINE_CLUSTER.includes(name(path)) && !MEMORY_CLUSTER.includes(name(path)) && !/\.test\.(ts|tsx)$/.test(path) && editorModules.test(text(path)),
      );
      expect(outside.map(name)).toEqual([]);
      const clusterImporter = /from "\.\/(MarginBoard|MarginCanvas|MarginPanel)"|practice-workspace\/(MarginBoard|MarginCanvas|MarginPanel)"/;
      const clusterOutside = walk(SRC).filter(
         (path) =>
            /\.(ts|tsx)$/.test(path) &&
            !MARGIN_CLUSTER.includes(name(path)) &&
            !MEMORY_CLUSTER.includes(name(path)) &&
            name(path) !== "components/practice-workspace/MarginBoardLoader.tsx" &&
            !/\.test\.(ts|tsx)$/.test(path) &&
            clusterImporter.test(text(path)),
      );
      expect(clusterOutside.map(name)).toEqual([]);
      const memoryBoard = text(join(SRC, "components/memory-diagrams/MemoryBoard.tsx"));
      expect(memoryBoard).toContain('dynamic(() => import("./MemoryEditorInner")');
      expect(memoryBoard).not.toMatch(/^import (?!type)[^;]*"\.\/MemoryEditorInner"/m);
      const marginLoader = text(join(SRC, "components/practice-workspace/MarginBoardLoader.tsx"));
      expect(marginLoader).toContain('dynamic(() => import("./MarginBoard")');
      expect(marginLoader).not.toMatch(/^import (?!type)[^;]*"\.\/MarginBoard"/m);
      const baselineShell = text(join(SRC, "components/practice-workspace/BaselineView.tsx"));
      expect(baselineShell).toContain('import("./BaselineCanvas")');
      expect(baselineShell).not.toMatch(/^import (?!type)[^;]*"\.\/BaselineCanvas"/m);
      const board = text(join(SRC, "components/practice-workspace/MarginBoard.tsx"));
      expect(board).toContain('import("./MarginCanvas")');
      expect(board).not.toMatch(/^import (?!type)[^;]*"\.\/MarginCanvas"/m);
      const loader = text(join(SRC, "components/practice-graph/DiagramEditorLoader.tsx"));
      expect(loader).toContain('dynamic(() => import("./DiagramEditor")');
      expect(loader).not.toMatch(/^import (?!type)[^;]*"\.\/DiagramEditor"/m);
   });

   it("adds no Mermaid editing, freehand, image, upload or URL input to the editor", () => {
      const editor = production.filter((path) => path.includes("practice-graph")).map((path) => text(path)).join("\n");
      expect(editor).not.toMatch(/mermaid|type="file"|type="url"|<img\b|<canvas\b|freehand|FileReader|createObjectURL/i);
   });

   it("reads no environment inside the client (the caller supplies the origin)", () => {
      for (const file of ["client.ts", "contract.ts", "availability.ts", "fakeApi.ts", "fakeAttempts.ts", "guards.ts", "autosave.ts", "stageSave.ts", "stages.ts"]) {
         expect(text(join(SRC, "lib/practice-workspace", file))).not.toContain("process.env");
      }
   });
});
