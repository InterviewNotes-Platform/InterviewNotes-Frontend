import type { ComponentProps } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createFakePracticeApi } from "@/lib/practice-workspace/fakeApi";
import { installFakeAttempts } from "@/lib/practice-workspace/fakeAttempts";
import { PRACTICE_TERMS_VERSION } from "@/lib/practice-terms";

const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("next/link", async () => {
   const { createElement } = await import("react");
   return { default: ({ prefetch, ...props }: ComponentProps<"a"> & { prefetch?: boolean }) => createElement("a", { "data-prefetch": String(prefetch), ...props }) };
});

import { PracticeCardsProvider } from "@/components/practice/CardPracticeEntry";
import { ProblemPracticeCard } from "./ProblemPracticeCard";

const API = "https://api.example.test";
const CONTENT = "problem.llm-attribute-extraction-pipeline";

beforeEach(() => {
   vi.stubEnv("NEXT_PUBLIC_PRACTICE_ENABLED", "true");
   push.mockReset();
});
afterEach(() => vi.unstubAllEnvs());

describe("ProblemPracticeCard on the outline's shared read", () => {
   it("recovers Resume through the provider's retry: first read fails, Retry, second read finds the open attempt", async () => {
      const api = createFakePracticeApi();
      installFakeAttempts(api, { consent: { requiredVersion: PRACTICE_TERMS_VERSION, accepted: true } });
      const token = api.signIn("ada");
      // The open attempt exists on the server from the start; the first batched read fails before it can be found.
      await api.fetch(`${API}/me/practice/attempts`, {
         method: "POST",
         headers: { Authorization: `Bearer ${token}`, "Idempotency-Key": "shared-retry-aaaaaa" },
         body: JSON.stringify({ content_id: CONTENT, mode: "self", target_seniority: "senior" }),
      });
      const realFetch = api.fetch.bind(api);
      let batched = 0;
      const failFirstBatch: typeof fetch = (input, init) => {
         const url = String(input);
         if (url.includes("/me/practice/attempts") && !url.includes("content_id")) {
            batched += 1;
            if (batched === 1) return Promise.reject(new TypeError("network"));
         }
         return realFetch(input as never, init);
      };
      render(
         <PracticeCardsProvider apiUrl={API} owner="ada" getAccessToken={async () => token} fetch={failFirstBatch}>
            <ProblemPracticeCard contentId={CONTENT} apiUrl={API} seniorities={["senior", "staff"]} owner="ada" getAccessToken={async () => token} fetch={realFetch} />
         </PracticeCardsProvider>
      );
      // The failed shared read is said in words, with Retry — and Start never takes Resume's place in the meantime.
      expect(await screen.findByText("We could not check your open attempts.")).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Retry" }));
      expect(await screen.findByRole("link", { name: "Resume at stage 1" })).toBeInTheDocument();
   });
});
