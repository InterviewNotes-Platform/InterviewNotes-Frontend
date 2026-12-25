import type { ComponentProps } from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AttemptDetailOut } from "@/lib/practice-workspace/types";
import { assembleCopyPrompt } from "@/lib/practice/pasteback/assemblePrompt";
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

   it("forwards each node's boundary membership, so the v3 prompt can list what sits inside (contract §2.2 item 8)", async () => {
      client(() => ok({ graph: { nodes: [{ id: "n1", type: "service", label: "API", boundary: "b1" }], edges: [], boundaries: [{ id: "b1", type: "trust_boundary", label: "Edge" }] } }));
      render(<PastebackCardLoader detail={detail()} />);
      await act(async () => {
         await Promise.resolve();
      });
      expect(lastShowcaseProps?.assemble.diagramNodes).toEqual([expect.objectContaining({ id: "n1", boundary: "b1" })]);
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
})

const at = "2026-12-24T00:00:00Z";
const ev = (seq: number, kind: string, text: string, extra = {}) => ({ event_id: `e${seq}`, seq, position: "design", kind, text, created_at: at, interviewer: null, check: null, ...extra });

function aiClient(events: unknown[], graph?: unknown) {
   practiceState.client = {
      capability: vi.fn(() => ok({ plan: "free" })),
      getDiagram: vi.fn(() => ok({ graph: graph ?? { nodes: [{ id: "n1", type: "database", subtype: "vector", label: "Vec", explanation: "x" }, { id: "n2", type: "service", subtype: null, label: "API", explanation: "y" }], edges: [{ id: "e1", from: "n2", to: "n1", kind: "async", tag: "top-k", explanation: "" }], boundaries: [] } })),
      getTranscript: vi.fn(() => ok({ events, pending: [] })),
   };
}

async function assembledPrompt(events: unknown[], over: Partial<AttemptDetailOut> = {}, graph?: unknown): Promise<string> {
   aiClient(events, graph);
   render(<PastebackCardLoader detail={detail({ mode: "ai", ...over })} />);
   await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
   });
   if (!lastShowcaseProps) throw new Error("showcase did not mount");
   const result = assembleCopyPrompt({ ...lastShowcaseProps.assemble, category: "system_design", freeLessons: [] });
   if (result.kind !== "ok") throw new Error("over cap");
   return result.prompt;
}

describe("the paste-back copy-prompt contract fidelity", () => {
   beforeEach(() => {
      vi.stubEnv("NEXT_PUBLIC_PRACTICE_PASTEBACK_ENABLED", "true");
      lastShowcaseProps = null;
      practiceState.owner = "user-a";
   });

   it("carries the node subtype and the edge kind and learner label", async () => {
      const prompt = await assembledPrompt([]);
      expect(prompt).toContain("database (vector): Vec");
      expect(prompt).toContain("API -> Vec (async): top-k");
   });

   it("marks an empty edge explanation [empty], as for nodes", async () => {
      const prompt = await assembledPrompt([]);
      const edges = prompt.split("Diagram edges\n")[1].split("\n\nDiagram boundaries")[0];
      expect(edges).toContain("[empty]");
   });

   it("carries the stage-check questions the interviewer asked, not just the summary", async () => {
      const prompt = await assembledPrompt([ev(1, "stage_check", "SUM", { check: { summary: "SUM", questions: [{ text: "CHECKQ?" }] } })]);
      expect(prompt).toContain("Stage check: SUM");
      expect(prompt).toContain("CHECKQ?");
   });

   it("shows a posed follow-up once, never doubled across the interviewer turn and the posed record", async () => {
      const prompt = await assembledPrompt([ev(1, "interviewer", "FQ?", { interviewer: { move: "pose_followup", message: "FQ?" } }), ev(2, "followup_posed", "FQ?")]);
      expect(prompt.split("FQ?").length - 1).toBe(1);
      expect(prompt).toContain("Follow-up question: FQ?");
   });

   it("orders events on the real attempt sequence across history and transcript", async () => {
      const prompt = await assembledPrompt([ev(1, "learner", "EARLIER")], {
         history: [{ event_id: "h5", seq: 5, position: "design", kind: "self_question", text: "LATER", created_at: at }],
      } as never);
      expect(prompt.indexOf("EARLIER")).toBeLessThan(prompt.indexOf("LATER"));
   });

   it("pages the transcript at the maximum page size until a short page returns", async () => {
      const page1 = Array.from({ length: 200 }, (_, index) => ev(index + 1, "learner", `turn ${index + 1}`));
      const page2 = [ev(201, "learner", "turn 201")];
      aiClient([]);
      practiceState.client!.getTranscript = vi.fn((_id: string, params: { afterSeq?: number; limit?: number }) => ok({ events: params.afterSeq ? page2 : page1, pending: [] }));
      render(<PastebackCardLoader detail={detail({ mode: "ai" })} />);
      await act(async () => {
         await new Promise((resolve) => setTimeout(resolve, 20));
      });
      const calls = practiceState.client!.getTranscript!.mock.calls;
      expect(calls[0][1]).toEqual({ afterSeq: undefined, limit: 200 });
      expect(calls[1][1]).toEqual({ afterSeq: 200, limit: 200 });
      if (!lastShowcaseProps) throw new Error("showcase did not mount");
      expect(lastShowcaseProps.assemble.interviewEvents).toHaveLength(201);
   });
});
