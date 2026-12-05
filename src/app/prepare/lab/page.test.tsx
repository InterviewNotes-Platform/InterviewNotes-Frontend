import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import BehavioralLabPage from "./page";

vi.mock("next/navigation", () => ({
    notFound: () => {
        throw new Error("NEXT_NOT_FOUND");
    },
}));

afterEach(() => vi.unstubAllEnvs());

describe("Behavioral V2 lab page", () => {
    it("is not found while the lab flag is off", async () => {
        vi.stubEnv("NEXT_PUBLIC_BEHAVIORAL_LAB_ENABLED", "");
        await expect(BehavioralLabPage({ searchParams: Promise.resolve({}) })).rejects.toThrow("NEXT_NOT_FOUND");
    });

    it("opens the requested direction when enabled", async () => {
        vi.stubEnv("NEXT_PUBLIC_BEHAVIORAL_LAB_ENABLED", "true");
        render(await BehavioralLabPage({ searchParams: Promise.resolve({ view: "graph" }) }));
        expect(screen.getByRole("tab", { name: "Story Graph" })).toHaveAttribute("aria-selected", "true");
        expect(screen.getByText(/Sample data/)).toBeInTheDocument();
    });

    it("falls back to the timeline for an unknown view", async () => {
        vi.stubEnv("NEXT_PUBLIC_BEHAVIORAL_LAB_ENABLED", "true");
        render(await BehavioralLabPage({ searchParams: Promise.resolve({ view: "nope" }) }));
        expect(screen.getByRole("tab", { name: "Career Timeline" })).toHaveAttribute("aria-selected", "true");
    });
});
