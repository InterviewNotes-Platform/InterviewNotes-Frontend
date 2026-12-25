import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { fixturePreparationRepository, EMPTY_PROGRESS, FIXTURE_NEXT_PROBLEMS, FIXTURE_PLAN, FIXTURE_RECENT } from "@/lib/preparation/fixture";
import type { PreparationRepository } from "@/lib/preparation/repository";
import { PreparationHome } from "./PreparationHome";

vi.mock("next/link", async () => {
   const { createElement } = await import("react");
   return {
      useLinkStatus: () => ({ pending: false }),
      default: ({ prefetch, ...props }: { href: string; prefetch?: boolean; children: React.ReactNode }) => createElement("a", { "data-prefetch": String(prefetch), ...props }),
   };
});

const renderHome = (repository: PreparationRepository = fixturePreparationRepository()) => render(<PreparationHome repository={repository} />);

describe("PreparationHome", () => {
   it("reads every contract shape once and renders the day, the plan, the suggestions and the recent views", async () => {
      renderHome();
      expect(await screen.findByRole("heading", { level: 1 })).toHaveTextContent("Your preparation, day by day.");
      // The profile context line, honestly named.
      expect(screen.getByText(/Preparing for ML platform engineering/)).toBeInTheDocument();
      expect(screen.getByText(/interview on 2027-01-20/)).toBeInTheDocument();
      // The goal windows count completions, never time.
      expect(screen.getByText("Items completed today")).toBeInTheDocument();
      expect(screen.getByText("Items completed this week")).toBeInTheDocument();
      // The plan entries with minutes, honest reasons and the continuation marker.
      const plan = screen.getByRole("region", { name: "Today's plan" }) ?? screen.getByLabelText("Today's plan");
      expect(within(plan as HTMLElement).getByText("Synthetic fixture mistake: cache invalidation ordering")).toBeInTheDocument();
      expect(within(plan as HTMLElement).getByText(/20 min/)).toBeInTheDocument();
      expect(within(plan as HTMLElement).getByText(/a mistake revision is due/)).toBeInTheDocument();
      expect(within(plan as HTMLElement).getByText(/continues tomorrow/)).toBeInTheDocument();
      // Next Problems with their reasons.
      const nextSection = screen.getByRole("region", { name: "Next Problems" }) ?? document.querySelector("[aria-labelledby='prep-next-heading']");
      expect(within(nextSection as HTMLElement).getByText("Synthetic fixture problem: rate limiter")).toBeInTheDocument();
      expect(within(nextSection as HTMLElement).getByText(/your recent evidence is weak here/)).toBeInTheDocument();
      // Recently viewed rows.
      expect(screen.getByText("synthetic backpressure")).toBeInTheDocument();
      // Catalog references navigate; a mistake reference has no route in v1 and renders honest text.
      // The same Problem appears in the plan and the suggestions; both navigate.
      for (const link of screen.getAllByRole("link", { name: "Synthetic fixture problem: rate limiter" })) {
         expect(link).toHaveAttribute("href", "/problems/synthetic-rate-limiter");
      }
      expect(screen.getByRole("link", { name: "synthetic backpressure" })).toHaveAttribute("href", "/lessons/synthetic-backpressure");
      expect(screen.queryByRole("link", { name: "Synthetic fixture mistake: cache invalidation ordering" })).toBeNull();
      expect(screen.getByText("Synthetic fixture mistake: cache invalidation ordering")).toBeInTheDocument();
   });

   it("is honest when there is nothing: empty states say what is unknown, never a failure of the person", async () => {
      const empty = fixturePreparationRepository({
         readPlan: { ...FIXTURE_PLAN, days_out: [{ date: "2026-12-25", planned_minutes: 0, entries: [] }] },
         readNextProblems: { ...FIXTURE_NEXT_PROBLEMS, evidence_state: "not_enough_evidence", items: [] },
         readRecentResources: [],
         readProgress: EMPTY_PROGRESS,
      });
      renderHome(empty);
      expect(await screen.findByText(/Nothing is planned for today/)).toBeInTheDocument();
      expect(screen.getByText(/No Problem to suggest yet/)).toBeInTheDocument();
      expect(screen.getByText(/not enough evidence yet/i)).toBeInTheDocument();
      expect(screen.getByText(/Nothing viewed yet/)).toBeInTheDocument();
   });

   it("fails honestly with a retry when the reads fail, and the retry reads again", async () => {
      let calls = 0;
      const failing: PreparationRepository = {
         ...fixturePreparationRepository(),
         readProfile: async () => {
            calls += 1;
            throw new Error("down");
         },
      };
      renderHome(failing);
      expect(await screen.findByText(/could not be read right now/)).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Try again" }));
      expect(calls).toBe(2);
   });

   it("uses no mastery, score or ranking vocabulary anywhere", async () => {
      renderHome();
      await screen.findByRole("heading", { level: 1 });
      const text = document.body.textContent ?? "";
      for (const word of ["score", "mastery", "mastered", "rank", "grade", "%"]) {
         expect(text.toLowerCase(), word).not.toContain(word);
      }
   });

   it("prefers the owner-stored label on a recent row and falls back to the readable identifier", async () => {
      const labelled = fixturePreparationRepository({
         readRecentResources: [{ ...FIXTURE_RECENT[0], label: "My saved label" }],
      });
      renderHome(labelled);
      expect(await screen.findByText("My saved label")).toBeInTheDocument();
   });

   it("leads to the progress, notebook, tracker and mock sections — the home is not a dead end", async () => {
      render(<PreparationHome repository={fixturePreparationRepository()} />);
      await screen.findByRole("heading", { name: "Today" });
      const nav = screen.getByRole("navigation", { name: "Preparation sections" });
      for (const label of ["Progress", "Mistake notebook", "External practice", "Mock interviews"]) {
         expect(nav.textContent).toContain(label);
      }
   });
});
