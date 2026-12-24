import type { ComponentProps } from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AttemptDetailOut } from "@/lib/practice-workspace/types";
import type { PastebackShowcase } from "./PastebackShowcase";

type ShowcaseProps = ComponentProps<typeof PastebackShowcase>;

let lastShowcaseProps: ShowcaseProps | null = null;

vi.mock("./PastebackShowcase", async () => {
   const { createElement } = await import("react");
   return {
      PastebackShowcase: (props: ShowcaseProps) => {
         lastShowcaseProps = props;
         return createElement("div", { "data-showcase": "" }, props.copyBlocker ? createElement("button", { type: "button", onClick: props.copyBlocker.onRetry }, "Try loading it again") : null);
      },
   };
});

const practiceState = {
   owner: "user-a" as string | null,
   client: null as null | {
      capability: ReturnType<typeof vi.fn>;
      getDiagram: ReturnType<typeof vi.fn>;
      getTranscript?: ReturnType<typeof vi.fn>;
   },
   signal: new AbortController().signal,
};

vi.mock("./practiceSession", () => ({ usePracticeSession: () => practiceState }));

import { PastebackCardLoader } from "./PastebackCardLoader";

function detail(over: Partial<AttemptDetailOut> = {}): AttemptDetailOut {
   return {
      id: "attempt-1",
      content_id: "problem.test",
      mode: "self",
      target_seniority: "senior",
      category: "system_design",
      challenge: { title: "Test problem", prompt: [{ type: "markdown", text: "Design it." }] },
      stage_work: [],
      history: [],
      ...over,
   } as AttemptDetailOut;
}

const ok = (data: unknown) => Promise.resolve({ status: "ok", data });
const fail = () => Promise.resolve({ status: "error" });

function client(diagram: () => Promise<unknown>) {
   practiceState.client = {
      capability: vi.fn(() => ok({ plan: "free" })),
      getDiagram: vi.fn(diagram),
   };
}

describe("the paste-back card loader failure states (contract §2.2)", () => {
   beforeEach(() => {
      vi.stubEnv("NEXT_PUBLIC_PRACTICE_PASTEBACK_ENABLED", "true");
      lastShowcaseProps = null;
      practiceState.owner = "user-a";
   });

   it("a failed diagram load blocks copying and the retry loads it again", async () => {
      let calls = 0;
      client(() => {
         calls += 1;
         return calls === 1 ? fail() : ok({ graph: { nodes: [{ id: "n1", type: "service", label: "API" }], edges: [], boundaries: [] } });
      });
      render(<PastebackCardLoader detail={detail()} />);
      // First load fails: the showcase mounts with copying blocked rather than a false [none].
      expect(await screen.findByRole("button", { name: "Try loading it again" })).toBeTruthy();
      expect(lastShowcaseProps?.copyBlocker).toBeTruthy();
      expect(lastShowcaseProps?.assemble.diagramNodes).toEqual([]);
      await act(async () => {
         fireEvent.click(screen.getByRole("button", { name: "Try loading it again" }));
         await Promise.resolve();
      });
      // The retry re-reads the diagram; once it loads, copying unblocks and the nodes are real.
      expect(practiceState.client?.getDiagram).toHaveBeenCalledTimes(2);
      expect(screen.queryByRole("button", { name: "Try loading it again" })).toBeNull();
      expect(lastShowcaseProps?.copyBlocker).toBeNull();
      expect(lastShowcaseProps?.assemble.diagramNodes).toEqual([{ id: "n1", type: "service", label: "API", explanation: undefined }]);
   });

   it("an empty diagram loads fine and stays copyable — [none] is honest when the diagram is genuinely empty", async () => {
      client(() => ok({ graph: { nodes: [], edges: [], boundaries: [] } }));
      render(<PastebackCardLoader detail={detail()} />);
      await act(async () => {
         await Promise.resolve();
      });
      expect(lastShowcaseProps).not.toBeNull();
      expect(lastShowcaseProps?.copyBlocker).toBeNull();
      expect(screen.queryByRole("button", { name: "Try loading it again" })).toBeNull();
   });

   it("a non-free plan or a premium answer renders nothing at all", async () => {
      client(() => ok({ graph: { nodes: [], edges: [], boundaries: [] } }));
      practiceState.client!.capability = vi.fn(() => ok({ plan: "premium" }));
      render(<PastebackCardLoader detail={detail()} />);
      await act(async () => {
         await Promise.resolve();
      });
      expect(lastShowcaseProps).toBeNull();
   });

   it("carries diagram boundaries into the assembly input", async () => {
      client(() => ok({ graph: { nodes: [], edges: [], boundaries: [{ id: "b1", type: "trust_boundary", label: "Edge" }] } }));
      render(<PastebackCardLoader detail={detail()} />);
      await act(async () => {
         await Promise.resolve();
      });
      expect(lastShowcaseProps?.assemble.diagramBoundaries).toEqual([{ id: "b1", type: "trust_boundary", label: "Edge" }]);
   });
});
