import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { SkipToInput } from "./SkipLink";

function container() {
    return (
        <div>
            <SkipToInput target="writing" label="Skip to writing" />
            <div id="writing">
                <input type="hidden" value="not-this" />
                <textarea aria-label="Body" />
            </div>
        </div>
    );
}

describe("SkipToInput", () => {
    it("is visually hidden until focused and carries the given label", () => {
        render(container());
        const link = screen.getByRole("link", { name: "Skip to writing" });
        expect(link).toHaveClass("sr-only");
        expect(link.className).toContain("focus:not-sr-only");
        expect(link).toHaveAttribute("href", "#writing");
    });

    it("moves focus into the first text control inside the target, skipping hidden inputs", () => {
        render(container());
        fireEvent.click(screen.getByRole("link", { name: "Skip to writing" }));
        expect(document.activeElement).toBe(screen.getByLabelText("Body"));
    });

    it("steals no focus when the target has no text control", () => {
        render(
            <div>
                <SkipToInput target="empty-region" label="Skip to writing" />
                <div id="empty-region">Nothing focusable</div>
            </div>
        );
        const link = screen.getByRole("link", { name: "Skip to writing" });
        fireEvent.click(link);
        expect(document.activeElement).not.toBe(link.closest("div"));
    });
});
