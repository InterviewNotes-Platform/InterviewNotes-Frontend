import type { ComponentProps } from "react";
import { renderToString } from "react-dom/server";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createFakePracticeApi } from "@/lib/practice-workspace/fakeApi";
import { installFakeAttempts } from "@/lib/practice-workspace/fakeAttempts";
import { PRACTICE_TERMS_VERSION } from "@/lib/practice-terms";
import type { CatalogSection } from "@/lib/catalog/types";

const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("next/link", async () => {
   const { createElement } = await import("react");
   return { default: ({ prefetch, ...props }: ComponentProps<"a"> & { prefetch?: boolean }) => createElement("a", { "data-prefetch": String(prefetch), ...props }) };
});

import { PracticeCardsProvider } from "@/components/practice/CardPracticeEntry";
import { ProblemPracticeEntryProvider } from "@/components/practice-workspace/ProblemEntryState";
import { ProblemPracticeCard } from "@/components/practice/ProblemPracticeCard";
import { PracticeFirstLine } from "@/components/practice/PracticeFirstLine";
import { SummaryPlace } from "./SummaryPlace";

const API = "https://api.example.test";
const CONTENT = "problem.llm-attribute-extraction-pipeline";
const TERMS = PRACTICE_TERMS_VERSION;

const SUMMARY: CatalogSection = {
   id: "summary-1",
   type: "summary",
   title: null,
   body: { format: "markdown@1", text: "One primary index per feed entity, and a short answer." },
};

function rig({ terminalRows = [] as Record<string, unknown>[], activeRows = [] as Record<string, unknown>[] } = {}) {
   const api = createFakePracticeApi();
   installFakeAttempts(api, { consent: { requiredVersion: TERMS, accepted: true } });
   const token = api.signIn("ada");
   api.script("list_attempts", (request) => {
      const rows = request.query.status === "active" ? activeRows : terminalRows;
      return { status: 200, body: { items: rows.filter((row) => (request.query.status ? row.status === request.query.status : true)), next_cursor: null } };
   });
   const ui = (props: { owner?: string | null; seniorities?: readonly string[]; access?: string } = {}) => (
      <PracticeCardsProvider apiUrl={API} owner="ada" getAccessToken={async () => token} fetch={api.fetch}>
         <ProblemPracticeEntryProvider>
            {/* The composition the reader renders: line, then summary, then the first chapter. */}
            <PracticeFirstLine contentId={CONTENT} seniorities={props.seniorities ?? ["senior"]} access={props.access} owner={props.owner} />
            <SummaryPlace section={SUMMARY} stayOnDeployment seniorities={props.seniorities ?? ["senior"]} access={props.access} owner={props.owner} />
            <section id="study-problem">Chapter one stands here.</section>
            <ProblemPracticeCard contentId={CONTENT} apiUrl={API} seniorities={["senior"]} owner="ada" getAccessToken={async () => token} fetch={api.fetch} />
         </ProblemPracticeEntryProvider>
      </PracticeCardsProvider>
   );
   return { api, token, ui };
}

const place = () => document.querySelector("[data-summary-place]") as HTMLDetailsElement;

async function settle() {
   await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
   });
}

beforeEach(() => {
   vi.stubEnv("NEXT_PUBLIC_PRACTICE_ENABLED", "true");
});
afterEach(() => vi.unstubAllEnvs());

describe("the closed summary place (RD-1 §6)", () => {
   it("carries the approved visible title, warning everyone that the worked answer is inside", () => {
      const { ui } = rig();
      render(ui());
      expect(screen.getByText("contains the worked answer", { exact: false })).toBeInTheDocument();
   });

   it("opens itself for a signed-out reader", async () => {
      const { ui } = rig();
      render(ui({ owner: null }));
      await waitFor(() => expect(place().open).toBe(true));
   });

   it("opens itself when practice is switched off", async () => {
      vi.stubEnv("NEXT_PUBLIC_PRACTICE_ENABLED", "");
      const { ui } = rig();
      render(ui({ owner: "ada" }));
      await waitFor(() => expect(place().open).toBe(true));
   });

   it("opens itself on a Problem that cannot be practised", async () => {
      const { ui } = rig();
      render(ui({ owner: "ada", seniorities: [] }));
      await waitFor(() => expect(place().open).toBe(true));
   });

   it("opens itself on a premium Problem, not practised in v1", async () => {
      const { ui } = rig();
      render(ui({ owner: "ada", access: "premium" }));
      await waitFor(() => expect(place().open).toBe(true));
   });

   it("opens itself once the same attempt read the card made finds a submitted attempt", async () => {
      const { ui } = rig({
         terminalRows: [{ id: "att-sub-1", content_id: CONTENT, mode: "self", target_seniority: "senior", status: "submitted", stages_done: 6, stages_total: 6, updated_at: "2026-12-20T10:00:00.000Z", created_at: "2026-12-20T09:00:00.000Z", submitted_at: "2026-12-20T10:00:00.000Z" }],
      });
      render(ui({ owner: "ada" }));
      expect(place().open).toBe(false);
      await waitFor(() => expect(place().open).toBe(true));
   });

   it("stays closed for a signed-in reader with practice on and nothing submitted", async () => {
      const { ui } = rig();
      render(ui({ owner: "ada" }));
      await settle();
      await settle();
      expect(place().open).toBe(false);
   });

   it("stays closed while the reads fail for a signed-in reader with practice on", async () => {
      const api = createFakePracticeApi();
      installFakeAttempts(api, { consent: { requiredVersion: TERMS, accepted: true } });
      const token = api.signIn("ada");
      api.script("list_attempts", () => ({ status: 500, body: { detail: "failure", code: "internal_error" } }));
      api.script("capability", () => ({ status: 500, body: { detail: "failure", code: "internal_error" } }));
      render(
         <PracticeCardsProvider apiUrl={API} owner="ada" getAccessToken={async () => token} fetch={api.fetch}>
            <ProblemPracticeEntryProvider>
               <SummaryPlace section={SUMMARY} stayOnDeployment seniorities={["senior"]} owner="ada" />
               <ProblemPracticeCard contentId={CONTENT} apiUrl={API} seniorities={["senior"]} owner="ada" getAccessToken={async () => token} fetch={api.fetch} />
            </ProblemPracticeEntryProvider>
         </PracticeCardsProvider>
      );
      await settle();
      await settle();
      expect(place().open).toBe(false);
   });

   it("never closes again after the reader opened it", async () => {
      const { ui } = rig();
      render(ui({ owner: "ada" }));
      await settle();
      expect(place().open).toBe(false);
      fireEvent.click(screen.getByText("contains the worked answer", { exact: false }));
      expect(place().open).toBe(true);
      // Late answers arrive; the open place is never taken back.
      await settle();
      await settle();
      expect(place().open).toBe(true);
   });

   it("the worked answer in short is inside, in the served closed disclosure", () => {
      const { ui } = rig();
      render(ui({ owner: "ada" }));
      expect(place()).toHaveTextContent("One primary index per feed entity");
   });

   it("opens itself when the server says practice cannot be used here (service-unavailable)", async () => {
      const api = createFakePracticeApi();
      installFakeAttempts(api, { consent: { requiredVersion: TERMS, accepted: true } });
      const token = api.signIn("ada");
      api.script("capability", { status: 200, body: { practice_available: false, practice_ready: false, ai_available: false, voice_available: false, plan: "free", consent: { practice_data: "accepted", practice_ai: "accepted" }, limits: null, seniorities: [] } });
      render(
         <PracticeCardsProvider apiUrl={API} owner="ada" getAccessToken={async () => token} fetch={api.fetch}>
            <ProblemPracticeEntryProvider owner="ada">
               <SummaryPlace section={SUMMARY} stayOnDeployment seniorities={["senior"]} owner="ada" />
               <ProblemPracticeCard contentId={CONTENT} apiUrl={API} seniorities={["senior"]} owner="ada" getAccessToken={async () => token} fetch={api.fetch} />
            </ProblemPracticeEntryProvider>
         </PracticeCardsProvider>
      );
      await waitFor(() => expect(place().open).toBe(true));
   });

   it("opens itself when the Problem is not ready for practice (not-ready)", async () => {
      const api = createFakePracticeApi();
      installFakeAttempts(api, { consent: { requiredVersion: TERMS, accepted: true } });
      const token = api.signIn("ada");
      api.script("capability", { status: 200, body: { practice_available: true, practice_ready: false, ai_available: false, voice_available: false, plan: "free", consent: { practice_data: "accepted", practice_ai: "accepted" }, limits: null, seniorities: ["senior"] } });
      render(
         <PracticeCardsProvider apiUrl={API} owner="ada" getAccessToken={async () => token} fetch={api.fetch}>
            <ProblemPracticeEntryProvider owner="ada">
               <SummaryPlace section={SUMMARY} stayOnDeployment seniorities={["senior"]} owner="ada" />
               <ProblemPracticeCard contentId={CONTENT} apiUrl={API} seniorities={["senior"]} owner="ada" getAccessToken={async () => token} fetch={api.fetch} />
            </ProblemPracticeEntryProvider>
         </PracticeCardsProvider>
      );
      await waitFor(() => expect(place().open).toBe(true));
   });

   it("a finished attempt of reader A never opens the box for reader B in the same open page", async () => {
      const api = createFakePracticeApi();
      installFakeAttempts(api, { consent: { requiredVersion: TERMS, accepted: true } });
      const tokenA = api.signIn("ada");
      const tokenB = api.signIn("bruno");
      // The submitted attempt belongs to A alone: the scripted list answers it only to A's token.
      api.script("list_attempts", (request) => {
         const rows =
            request.token === tokenA && request.query.status !== "active"
               ? [{ id: "att-a-1", content_id: CONTENT, mode: "self", target_seniority: "senior", status: "submitted", stages_done: 6, stages_total: 6, updated_at: "2026-12-20T10:00:00.000Z", created_at: "2026-12-20T09:00:00.000Z", submitted_at: "2026-12-20T10:00:00.000Z" }]
               : [];
         return { status: 200, body: { items: rows.filter((row) => (request.query.status ? row.status === request.query.status : true)), next_cursor: null } };
      });
      const tree = (owner: string, token: string) => (
         <PracticeCardsProvider apiUrl={API} owner={owner} getAccessToken={async () => token} fetch={api.fetch}>
            <ProblemPracticeEntryProvider owner={owner}>
               <SummaryPlace section={SUMMARY} stayOnDeployment seniorities={["senior"]} owner={owner} />
               <ProblemPracticeCard contentId={CONTENT} apiUrl={API} seniorities={["senior"]} owner={owner} getAccessToken={async () => token} fetch={api.fetch} />
            </ProblemPracticeEntryProvider>
         </PracticeCardsProvider>
      );
      const { rerender } = render(tree("ada", tokenA));
      await waitFor(() => expect(place().open).toBe(true));
      rerender(tree("bruno", tokenB));
      // B can still practise and has nothing submitted: the box starts closed again for B, and stays closed.
      await waitFor(() => expect(place().open).toBe(false));
      await settle();
      await settle();
      expect(place().open).toBe(false);
   });

   // 8118375574: the toggle flag is bound to the session generation. Reader A closes the box themselves; the
   // account changes to reader B, who has already submitted — the box must open by itself for B exactly as if A
   // had never touched it, because A's toggle belongs to A's session, not to the page.
   it("opens by itself for a second reader who has already submitted, even though the first reader closed the box", async () => {
      const api = createFakePracticeApi();
      installFakeAttempts(api, { consent: { requiredVersion: TERMS, accepted: true } });
      const tokenA = api.signIn("ada");
      const tokenB = api.signIn("bruno");
      // The submitted attempt belongs to B alone this time.
      api.script("list_attempts", (request) => {
         const rows =
            request.token === tokenB && request.query.status !== "active"
               ? [{ id: "att-b-1", content_id: CONTENT, mode: "self", target_seniority: "senior", status: "submitted", stages_done: 6, stages_total: 6, updated_at: "2026-12-20T10:00:00.000Z", created_at: "2026-12-20T09:00:00.000Z", submitted_at: "2026-12-20T10:00:00.000Z" }]
               : [];
         return { status: 200, body: { items: rows.filter((row) => (request.query.status ? row.status === request.query.status : true)), next_cursor: null } };
      });
      const tree = (owner: string, token: string) => (
         <PracticeCardsProvider apiUrl={API} owner={owner} getAccessToken={async () => token} fetch={api.fetch}>
            <ProblemPracticeEntryProvider owner={owner}>
               <SummaryPlace section={SUMMARY} stayOnDeployment seniorities={["senior"]} owner={owner} />
               <ProblemPracticeCard contentId={CONTENT} apiUrl={API} seniorities={["senior"]} owner={owner} getAccessToken={async () => token} fetch={api.fetch} />
            </ProblemPracticeEntryProvider>
         </PracticeCardsProvider>
      );
      const { rerender } = render(tree("ada", tokenA));
      await settle();
      await settle();
      // A opens the box and closes it again: their toggle is recorded in their own generation.
      expect(place().open).toBe(false);
      fireEvent.click(screen.getByText("contains the worked answer", { exact: false }));
      expect(place().open).toBe(true);
      fireEvent.click(screen.getByText("contains the worked answer", { exact: false }));
      expect(place().open).toBe(false);
      rerender(tree("bruno", tokenB));
      // B has submitted: the box opens by itself for B even though A closed it — A's toggle died with A's generation.
      await waitFor(() => expect(place().open).toBe(true));
   });

   it("is served open in the HTML when practice is switched off in the build", () => {
      vi.stubEnv("NEXT_PUBLIC_PRACTICE_ENABLED", "");
      const html = renderToString(<SummaryPlace section={SUMMARY} stayOnDeployment seniorities={["senior"]} />);
      const tag = html.slice(html.indexOf("<details"), html.indexOf(">", html.indexOf("<details")) + 1);
      expect(tag).toContain("open");
   });

   it("is served open in the HTML on a Problem that cannot be practised", () => {
      const html = renderToString(<SummaryPlace section={SUMMARY} stayOnDeployment seniorities={[]} />);
      const tag = html.slice(html.indexOf("<details"), html.indexOf(">", html.indexOf("<details")) + 1);
      expect(tag).toContain("open");
   });

   it("is served closed in the HTML when practice is possible, so it never spoils before JavaScript runs", () => {
      const html = renderToString(<SummaryPlace section={SUMMARY} stayOnDeployment seniorities={["senior"]} />);
      const tag = html.slice(html.indexOf("<details"), html.indexOf(">", html.indexOf("<details")) + 1);
      expect(tag).not.toContain("open");
   });
});

describe("the Practise-first line (RD-1 §6.2)", () => {
   it("carries the approved wording with a Practise anchor to the one practice entry when nothing is open", async () => {
      const { ui } = rig();
      render(ui({ owner: "ada" }));
      const link = await screen.findByRole("link", { name: "Practise" });
      expect(link).toHaveAttribute("href", "#practice-card-heading");
      expect(screen.getByText(/Want to try it first\?/)).toBeInTheDocument();
      expect(screen.getByText(/The summary and everything after the problem statement contain the worked answer\./)).toBeInTheDocument();
   });

   it("offers Resume practice straight at the open attempt when there is one", async () => {
      const { ui } = rig({
         activeRows: [{ id: "att-open-1", content_id: CONTENT, mode: "self", target_seniority: "senior", status: "active", stages_done: 1, stages_total: 6, updated_at: "2026-12-20T10:00:00.000Z", created_at: "2026-12-20T09:00:00.000Z", submitted_at: null }],
      });
      render(ui({ owner: "ada" }));
      const link = await screen.findByRole("link", { name: "Resume practice" });
      expect(link).toHaveAttribute("href", "/practice/attempts/att-open-1");
      expect(screen.queryByRole("link", { name: "Practise" })).toBeNull();
   });

   // RD-1 design amendment (8117133369/2): once the learner has a submitted or revealed attempt and none open the
   // box opens by itself — the line would only repeat it, so it hides. Resume practice stays whenever an attempt is open.
   it("hides once the reader has a submitted attempt and none open", async () => {
      const { ui } = rig({
         terminalRows: [{ id: "att-sub-1", content_id: CONTENT, mode: "self", target_seniority: "senior", status: "submitted", stages_done: 6, stages_total: 6, updated_at: "2026-12-20T10:00:00.000Z", created_at: "2026-12-20T09:00:00.000Z", submitted_at: "2026-12-20T10:00:00.000Z" }],
      });
      render(ui({ owner: "ada" }));
      await settle();
      await settle();
      expect(screen.queryByText(/Want to try it first\?/)).toBeNull();
   });

   it("stays with Resume practice when a submitted attempt and an open one both exist", async () => {
      const { ui } = rig({
         terminalRows: [{ id: "att-sub-1", content_id: CONTENT, mode: "self", target_seniority: "senior", status: "submitted", stages_done: 6, stages_total: 6, updated_at: "2026-12-20T10:00:00.000Z", created_at: "2026-12-20T09:00:00.000Z", submitted_at: "2026-12-20T10:00:00.000Z" }],
         activeRows: [{ id: "att-open-1", content_id: CONTENT, mode: "self", target_seniority: "senior", status: "active", stages_done: 1, stages_total: 6, updated_at: "2026-12-20T10:00:00.000Z", created_at: "2026-12-20T09:00:00.000Z", submitted_at: null }],
      });
      render(ui({ owner: "ada" }));
      const link = await screen.findByRole("link", { name: "Resume practice" });
      expect(link).toHaveAttribute("href", "/practice/attempts/att-open-1");
   });

   it("is absent for a signed-out reader", async () => {
      const { ui } = rig();
      render(ui({ owner: null }));
      await settle();
      expect(screen.queryByText(/Want to try it first\?/)).toBeNull();
   });

   it("is absent on a Problem that cannot be practised", async () => {
      const { ui } = rig();
      render(ui({ owner: "ada", seniorities: [] }));
      await settle();
      expect(screen.queryByText(/Want to try it first\?/)).toBeNull();
   });

   it("is absent when practice is switched off", async () => {
      vi.stubEnv("NEXT_PUBLIC_PRACTICE_ENABLED", "");
      const { ui } = rig();
      render(ui({ owner: "ada" }));
      await settle();
      expect(screen.queryByText(/Want to try it first\?/)).toBeNull();
   });

   it("offers the line on a standalone Problem, where no outline carries the batched read (Devin Review)", async () => {
      const api = createFakePracticeApi();
      installFakeAttempts(api, { consent: { requiredVersion: TERMS, accepted: true } });
      const token = api.signIn("ada");
      api.script("list_attempts", (request) => {
         const rows =
            request.query.status === "active"
               ? [{ id: "att-solo-1", content_id: CONTENT, mode: "self", target_seniority: "senior", status: "active", stages_done: 2, stages_total: 6, updated_at: "2026-12-20T10:00:00.000Z", created_at: "2026-12-20T09:00:00.000Z", submitted_at: null }]
               : [];
         return { status: 200, body: { items: rows, next_cursor: null } };
      });
      // No PracticeCardsProvider: exactly the standalone page — the card's own read is the one read there is.
      render(
         <ProblemPracticeEntryProvider owner="ada">
            <PracticeFirstLine contentId={CONTENT} seniorities={["senior"]} owner="ada" />
            <ProblemPracticeCard contentId={CONTENT} apiUrl={API} seniorities={["senior"]} owner="ada" getAccessToken={async () => token} fetch={api.fetch} />
         </ProblemPracticeEntryProvider>
      );
      const link = await screen.findByRole("link", { name: "Resume practice" });
      expect(link).toHaveAttribute("href", "/practice/attempts/att-solo-1");
   });

   it("renders the three elements in the approved order: the line, the summary, the first chapter", async () => {
      const { ui } = rig();
      render(ui({ owner: "ada" }));
      await screen.findByText(/Want to try it first\?/);
      const order = await waitFor(() => {
         const line = document.querySelector("[data-practice-first-line]");
         const summary = document.querySelector("[data-summary-place]");
         const chapter = document.querySelector("#study-problem");
         expect(line).not.toBeNull();
         expect(summary).not.toBeNull();
         expect(chapter).not.toBeNull();
         return (
            (line!.compareDocumentPosition(summary!) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0 &&
            (summary!.compareDocumentPosition(chapter!) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0
         );
      });
      expect(order).toBe(true);
   });
});
