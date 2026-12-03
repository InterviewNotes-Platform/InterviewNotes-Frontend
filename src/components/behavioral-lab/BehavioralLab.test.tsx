import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SAMPLE_GRAPH } from "@/lib/experience-graph/fixture";
import { readSaved } from "@/lib/experience-graph/storage";
import { BehavioralLab } from "./BehavioralLab";

const FACT = "I paged the database team and proposed rolling back the connection-pool change.";
const CAPTURE = "We rolled back the bad deploy within hours. Cut paging alerts by 40% over a quarter.";

let fetchSpy: ReturnType<typeof vi.fn>;

beforeEach(() => {
    window.localStorage.clear();
    fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
});

afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
});

function captureText(text: string, confidential = false) {
    fireEvent.change(screen.getByLabelText("What happened"), { target: { value: text } });
    if (confidential) fireEvent.click(screen.getByLabelText("Contains confidential employer detail"));
    fireEvent.click(screen.getByRole("button", { name: "Suggest facts" }));
}

describe("Behavioral lab", () => {
    it("captures offline: unconfirmed, marked confidential, and no network request", () => {
        render(<BehavioralLab initialView="timeline" />);
        captureText(CAPTURE, true);
        expect(screen.getByRole("status")).toHaveTextContent("2 facts suggested below, unconfirmed.");
        expect(screen.getAllByText(/Unconfirmed · .* · Confidential/)).toHaveLength(2);
        expect(fetchSpy).not.toHaveBeenCalled();
    });

    it("keeps edits after a reload and clears them on reset", () => {
        const first = render(<BehavioralLab initialView="timeline" />);
        captureText(CAPTURE);
        first.unmount();

        render(<BehavioralLab initialView="timeline" />);
        expect(screen.getAllByText("Cut paging alerts by 40% over a quarter.").length).toBeGreaterThan(0);

        fireEvent.click(screen.getByRole("button", { name: "Reset sample" }));
        expect(screen.queryByText("Cut paging alerts by 40% over a quarter.")).toBeNull();
        expect(readSaved()).toEqual(SAMPLE_GRAPH);
    });

    it("correcting a fact marks its story stale without rewriting it, until the story is reviewed; undo restores it", () => {
        render(<BehavioralLab initialView="timeline" />);
        fireEvent.click(screen.getAllByRole("button", { name: `Correct: ${FACT}` })[0]);
        fireEvent.change(screen.getByLabelText("Correct this fact"), { target: { value: "I paged the database team and rolled back the pool change." } });
        fireEvent.click(screen.getByRole("button", { name: "Save correction" }));

        const banner = screen.getByRole("heading", { name: /a fact you corrected/ });
        expect(banner).toBeInTheDocument();
        expect(screen.getByText(/Correction saved\. \d+ stor/)).toBeInTheDocument();
        expect(screen.getByRole("link", { name: "review now" })).toHaveAttribute("href", "#stale-review");
        expect(screen.getAllByText(/· needs review$/).length).toBeGreaterThan(0);
        expect(readSaved()!.stories).toEqual(SAMPLE_GRAPH.stories);

        // The fact feeds more than one story; each is reviewed on its own.
        while (screen.queryAllByRole("button", { name: "Save and mark reviewed" }).length) fireEvent.click(screen.getAllByRole("button", { name: "Save and mark reviewed" })[0]);
        expect(screen.queryByRole("heading", { name: /a fact you corrected/ })).toBeNull();

        fireEvent.click(screen.getByRole("button", { name: "Undo last change" }));
        expect(screen.getByRole("heading", { name: /a fact you corrected/ })).toBeInTheDocument();
    });

    it("saving a review keeps a story edit made elsewhere while the review was open", () => {
        render(<BehavioralLab initialView="timeline" />);
        fireEvent.click(screen.getAllByRole("button", { name: `Correct: ${FACT}` })[0]);
        fireEvent.change(screen.getByLabelText("Correct this fact"), { target: { value: "I paged the database team and rolled back the pool change." } });
        fireEvent.click(screen.getByRole("button", { name: "Save correction" }));

        fireEvent.click(screen.getByRole("tab", { name: "Story Graph" }));
        fireEvent.click(screen.getByRole("button", { name: /Calling the rollback during a failover/ }));
        const details = within(screen.getByRole("complementary", { name: "Selection details" }));
        fireEvent.click(details.getByRole("button", { name: "Edit story" }));
        expect(details.getByLabelText(/title/i)).toHaveFocus();
        fireEvent.change(details.getByLabelText(/situation/i), { target: { value: "Edited in the Story Graph." } });
        fireEvent.click(details.getByRole("button", { name: "Save story" }));
        expect(details.getByRole("button", { name: "Edit story" })).toHaveFocus();

        fireEvent.click(screen.getAllByRole("button", { name: "Save and mark reviewed" })[0]);
        expect(readSaved()!.stories.find((s) => s.id === "s-rollback")!.situation).toBe("Edited in the Story Graph.");
    });
});
