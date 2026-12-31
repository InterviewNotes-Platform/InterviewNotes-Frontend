import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { CanvasDownloadBoundary } from "./MarginBoard";

function Bomb({ armed }: { armed: boolean }) {
   if (armed) throw new Error("the chunk download failed");
   return <p>The drawing is here.</p>;
}

/** The boundary around a child whose failure is intermittent, the shape of a failed download that a later retry can clear. */
function Harness() {
   const [armed, setArmed] = useState(true);
   const [attempt, setAttempt] = useState(0);
   return (
      <div>
         <p>Your notes stay here.</p>
         <CanvasDownloadBoundary
            onRetry={() => {
               setArmed(false);
               setAttempt((n) => n + 1);
            }}
         >
            <Bomb key={attempt} armed={armed} />
         </CanvasDownloadBoundary>
      </div>
   );
}

describe("CanvasDownloadBoundary", () => {
   it("a failed canvas download degrades only the canvas area — the margin beside it is never unmounted — and Try again recovers", () => {
      // The route error boundary never learns of the failure: silence the console noise jsdom would otherwise print.
      const quiet = vi.spyOn(console, "error").mockImplementation(() => undefined);
      try {
         render(<Harness />);
         // Only the canvas area degrades, to the same failure state a failed diagram read shows; the margin carries on.
         expect(screen.getByText("Your notes stay here.")).toBeInTheDocument();
         expect(screen.getByText("We could not load your diagram. Your written work is not affected.")).toBeInTheDocument();
         expect(screen.queryByText("The drawing is here.")).toBeNull();
         fireEvent.click(screen.getByRole("button", { name: "Try again" }));
         expect(screen.getByText("The drawing is here.")).toBeInTheDocument();
         expect(screen.getByText("Your notes stay here.")).toBeInTheDocument();
      } finally {
         quiet.mockRestore();
      }
   });
});
