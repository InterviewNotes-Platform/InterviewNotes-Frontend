import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import UnsubscribePage from "./page";

describe("/prepare/behavioral/unsubscribe", () => {
    it("renders the public confirmation without reading a session or requiring capability flags", async () => {
        render(await UnsubscribePage({ searchParams: Promise.resolve({ token: "id.signature" }) }));
        expect(screen.getByRole("heading", { name: "Weekly check-in email" })).toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Unsubscribe" })).toBeInTheDocument();
    });

    it("renders the safe invalid state when the token is absent", async () => {
        render(await UnsubscribePage({ searchParams: Promise.resolve({}) }));
        expect(screen.getByText("This unsubscribe link is invalid or incomplete.")).toBeInTheDocument();
    });
});
