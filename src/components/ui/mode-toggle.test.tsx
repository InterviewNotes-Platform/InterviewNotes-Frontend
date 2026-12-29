import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ModeToggle } from "./mode-toggle";

const themeMock = vi.hoisted(() => ({
    setTheme: vi.fn(),
}));

vi.mock("next-themes", () => ({
    useTheme: () => ({ theme: "dark", setTheme: themeMock.setTheme }),
}));

describe("ModeToggle", () => {
    it("exposes the current theme as radio menu state and selects another theme", async () => {
        render(<ModeToggle />);

        const trigger = screen.getByRole("button", { name: "Toggle theme" });
        trigger.focus();
        fireEvent.keyDown(trigger, { key: "Enter" });

        expect(await screen.findByRole("menuitemradio", { name: "Light" })).toHaveAttribute("aria-checked", "false");
        expect(screen.getByRole("menuitemradio", { name: "Dark" })).toHaveAttribute("aria-checked", "true");
        expect(screen.getByRole("menuitemradio", { name: "System" })).toHaveAttribute("aria-checked", "false");

        fireEvent.click(screen.getByRole("menuitemradio", { name: "System" }));
        expect(themeMock.setTheme).toHaveBeenCalledWith("system");
    });
});
