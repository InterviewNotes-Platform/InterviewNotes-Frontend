import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
    getUser: vi.fn(),
    createClient: vi.fn(),
    notFound: vi.fn(() => {
        throw new Error("NEXT_NOT_FOUND");
    }),
    redirect: vi.fn((to: string) => {
        throw new Error(`NEXT_REDIRECT:${to}`);
    }),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ notFound: mocks.notFound, redirect: mocks.redirect }));
vi.mock("@/lib/supabase/server", () => ({ createClient: mocks.createClient }));
vi.mock("@/lib/catalog/client", () => ({ getCatalogItem: vi.fn(async () => ({ status: "unavailable", cause: "transport" })) }));
vi.mock("@/components/behavioral-v2/BehavioralWorkspace", () => ({
    BehavioralWorkspace: (props: { source: string; initialView: string; missionsEnabled?: boolean; jdFitEnabled?: boolean; importEnabled?: boolean; recallEnabled?: boolean; textMockEnabled?: boolean; voiceEnabled?: boolean; checkInEnabled?: boolean; promotionEnabled?: boolean; competencies: { framework: string; id: string }[] }) => (
        <pre data-testid="ws">{JSON.stringify({ source: props.source, view: props.initialView, missions: props.missionsEnabled === true, jdFit: props.jdFitEnabled === true, importEnabled: props.importEnabled === true, recallEnabled: props.recallEnabled === true, textMock: props.textMockEnabled === true, voice: props.voiceEnabled === true, checkInEnabled: props.checkInEnabled === true, promotionEnabled: props.promotionEnabled === true, ids: props.competencies.map((c) => `${c.framework}:${c.id}`) })}</pre>
    ),
}));

import BehavioralPage from "./page";

const run = (view?: string, extra: Record<string, string> = {}) => BehavioralPage({ searchParams: Promise.resolve({ ...(view ? { view } : {}), ...extra }) });

beforeEach(() => {
    mocks.getUser.mockReset().mockResolvedValue({ data: { user: null } });
    mocks.createClient.mockReset().mockResolvedValue({ auth: { getUser: mocks.getUser } });
});
afterEach(() => vi.unstubAllEnvs());

describe("/prepare/behavioral", () => {
    it.each([
        ["both off", undefined, undefined],
        ["V2 off", "true", undefined],
        ["P7 off", undefined, "true"],
        ["V2 not exactly true", "true", "1"],
    ])("is not found with %s, before reading a session", async (_name, prep, v2) => {
        if (prep) vi.stubEnv("NEXT_PUBLIC_PREP_ENABLED", prep);
        if (v2) vi.stubEnv("NEXT_PUBLIC_BEHAVIORAL_V2_ENABLED", v2);
        await expect(run()).rejects.toThrow("NEXT_NOT_FOUND");
        expect(mocks.createClient).not.toHaveBeenCalled();
    });

    it("renders the fake-source workspace without a session, with stable competency IDs and the requested view", async () => {
        vi.stubEnv("NEXT_PUBLIC_PREP_ENABLED", "true");
        vi.stubEnv("NEXT_PUBLIC_BEHAVIORAL_V2_ENABLED", "true");
        render(await run("readiness"));
        const props = JSON.parse(screen.getByTestId("ws").textContent ?? "{}");
        expect(props).toMatchObject({ source: "fake", view: "readiness", jdFit: false });
        expect(props.ids).toEqual(expect.arrayContaining(["general:ownership", "amazon_lp:alp-ownership", "google:googleyness-ambiguity-clarification"]));
        expect(mocks.createClient).not.toHaveBeenCalled();
        expect(screen.getByText(/no AI service is called/)).toBeInTheDocument();
    });

    it("passes the pasted-JD capability only when its exact public flag is true", async () => {
        vi.stubEnv("NEXT_PUBLIC_PREP_ENABLED", "true");
        vi.stubEnv("NEXT_PUBLIC_BEHAVIORAL_V2_ENABLED", "true");
        vi.stubEnv("NEXT_PUBLIC_BEHAVIORAL_V2_JD_FIT_ENABLED", "true");
        render(await run("readiness"));
        expect(JSON.parse(screen.getByTestId("ws").textContent ?? "{}")).toMatchObject({ jdFit: true });
    });

    it("passes the import capability only when its exact public flag is true", async () => {
        vi.stubEnv("NEXT_PUBLIC_PREP_ENABLED", "true");
        vi.stubEnv("NEXT_PUBLIC_BEHAVIORAL_V2_ENABLED", "true");
        vi.stubEnv("NEXT_PUBLIC_BEHAVIORAL_V2_IMPORT_ENABLED", "true");
        render(await run("readiness"));
        expect(JSON.parse(screen.getByTestId("ws").textContent ?? "{}")).toMatchObject({ importEnabled: true });
    });


    it("passes the check-in capability only when its exact public flag is true", async () => {
        vi.stubEnv("NEXT_PUBLIC_PREP_ENABLED", "true");
        vi.stubEnv("NEXT_PUBLIC_BEHAVIORAL_V2_ENABLED", "true");
        vi.stubEnv("NEXT_PUBLIC_BEHAVIORAL_V2_CHECK_IN_ENABLED", "true");
        render(await run("checkin"));
        expect(JSON.parse(screen.getByTestId("ws").textContent ?? "{}")).toMatchObject({ view: "checkin", checkInEnabled: true });
    });

    it("keeps the check-in view closed until its own public flag is exactly true", async () => {
        vi.stubEnv("NEXT_PUBLIC_PREP_ENABLED", "true");
        vi.stubEnv("NEXT_PUBLIC_BEHAVIORAL_V2_ENABLED", "true");
        render(await run("checkin"));
        expect(JSON.parse(screen.getByTestId("ws").textContent ?? "{}")).toMatchObject({ view: "timeline", checkInEnabled: false });
    });

    it("passes the recall capability only when its exact public flag is true", async () => {
        vi.stubEnv("NEXT_PUBLIC_PREP_ENABLED", "true");
        vi.stubEnv("NEXT_PUBLIC_BEHAVIORAL_V2_ENABLED", "true");
        vi.stubEnv("NEXT_PUBLIC_BEHAVIORAL_V2_RECALL_ENABLED", "true");
        render(await run("recall"));
        expect(JSON.parse(screen.getByTestId("ws").textContent ?? "{}")).toMatchObject({ view: "recall", recallEnabled: true });
    });

    it("keeps the recall view closed until its own public flag is exactly true", async () => {
        vi.stubEnv("NEXT_PUBLIC_PREP_ENABLED", "true");
        vi.stubEnv("NEXT_PUBLIC_BEHAVIORAL_V2_ENABLED", "true");
        render(await run("recall"));
        expect(JSON.parse(screen.getByTestId("ws").textContent ?? "{}")).toMatchObject({ view: "timeline", recallEnabled: false });
    });


    it("passes the promotion capability only when its exact public flag is true", async () => {
        vi.stubEnv("NEXT_PUBLIC_PREP_ENABLED", "true");
        vi.stubEnv("NEXT_PUBLIC_BEHAVIORAL_V2_ENABLED", "true");
        vi.stubEnv("NEXT_PUBLIC_BEHAVIORAL_V2_PROMOTION_ENABLED", "true");
        render(await run("promotion"));
        expect(JSON.parse(screen.getByTestId("ws").textContent ?? "{}")).toMatchObject({ view: "promotion", promotionEnabled: true });
    });

    it("keeps the promotion view closed until its own public flag is exactly true", async () => {
        vi.stubEnv("NEXT_PUBLIC_PREP_ENABLED", "true");
        vi.stubEnv("NEXT_PUBLIC_BEHAVIORAL_V2_ENABLED", "true");
        render(await run("promotion"));
        expect(JSON.parse(screen.getByTestId("ws").textContent ?? "{}")).toMatchObject({ view: "timeline", promotionEnabled: false });
    });

    it("keeps the missions view closed until its own public flag is exactly true", async () => {
        vi.stubEnv("NEXT_PUBLIC_PREP_ENABLED", "true");
        vi.stubEnv("NEXT_PUBLIC_BEHAVIORAL_V2_ENABLED", "true");
        render(await run("missions"));
        expect(JSON.parse(screen.getByTestId("ws").textContent ?? "{}")).toMatchObject({ view: "timeline", missions: false });
    });

    it("opens the missions view only when its own flag is true", async () => {
        vi.stubEnv("NEXT_PUBLIC_PREP_ENABLED", "true");
        vi.stubEnv("NEXT_PUBLIC_BEHAVIORAL_V2_ENABLED", "true");
        vi.stubEnv("NEXT_PUBLIC_BEHAVIORAL_V2_MISSIONS_ENABLED", "true");
        render(await run("missions"));
        expect(JSON.parse(screen.getByTestId("ws").textContent ?? "{}")).toMatchObject({ view: "missions", missions: true });
    });

    it("keeps the text-mock view closed until its own public flag is exactly true", async () => {
        vi.stubEnv("NEXT_PUBLIC_PREP_ENABLED", "true");
        vi.stubEnv("NEXT_PUBLIC_BEHAVIORAL_V2_ENABLED", "true");
        render(await run("practice"));
        expect(JSON.parse(screen.getByTestId("ws").textContent ?? "{}")).toMatchObject({ view: "timeline", textMock: false });
    });

    it("opens the text-mock view only when its own flag is true", async () => {
        vi.stubEnv("NEXT_PUBLIC_PREP_ENABLED", "true");
        vi.stubEnv("NEXT_PUBLIC_BEHAVIORAL_V2_ENABLED", "true");
        vi.stubEnv("NEXT_PUBLIC_BEHAVIORAL_V2_TEXT_MOCK_ENABLED", "true");
        render(await run("practice"));
        expect(JSON.parse(screen.getByTestId("ws").textContent ?? "{}")).toMatchObject({ view: "practice", textMock: true });
    });


    it("keeps voice deferred in the product even when the local voice flag is set", async () => {
        vi.stubEnv("NEXT_PUBLIC_PREP_ENABLED", "true");
        vi.stubEnv("NEXT_PUBLIC_BEHAVIORAL_V2_ENABLED", "true");
        vi.stubEnv("NEXT_PUBLIC_BEHAVIORAL_V2_TEXT_MOCK_ENABLED", "true");
        vi.stubEnv("NEXT_PUBLIC_BEHAVIORAL_V2_VOICE_ENABLED", "true");
        render(await run("practice"));
        expect(JSON.parse(screen.getByTestId("ws").textContent ?? "{}")).toMatchObject({ view: "practice", textMock: true, voice: false });
        expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("The Interview Room");
    });

    it("sends a signed-out user to sign in when the source is the API", async () => {
        vi.stubEnv("NEXT_PUBLIC_PREP_ENABLED", "true");
        vi.stubEnv("NEXT_PUBLIC_BEHAVIORAL_V2_ENABLED", "true");
        vi.stubEnv("NEXT_PUBLIC_BEHAVIORAL_V2_SOURCE", "api");
        await expect(run()).rejects.toThrow("NEXT_REDIRECT:/login?redirect=%2Fprepare%2Fbehavioral");
        const practiceTarget = encodeURIComponent("/prepare/behavioral?view=practice&practice_session=00000000-0000-4000-8000-000000000000");
        await expect(run("practice", { practice_session: "00000000-0000-4000-8000-000000000000" })).rejects.toThrow(`NEXT_REDIRECT:/login?redirect=${practiceTarget}`);
    });
});
