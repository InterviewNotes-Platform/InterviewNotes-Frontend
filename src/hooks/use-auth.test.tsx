import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AuthRetryableFetchError } from "@supabase/supabase-js";
import { useAuth } from "./use-auth";

const mocks = vi.hoisted(() => ({
    getSession: vi.fn(),
    getUser: vi.fn(),
    onAuthStateChange: vi.fn(),
}));

vi.mock("@/lib/supabase/client", () => ({
    createClient: () => ({
        auth: {
            getSession: mocks.getSession,
            getUser: mocks.getUser,
            onAuthStateChange: mocks.onAuthStateChange,
        },
    }),
}));

const USER = {
    id: "user-1",
    email: "ada@example.com",
    user_metadata: { full_name: "Ada Lovelace" },
    app_metadata: {},
    aud: "authenticated",
    created_at: "2026-01-01T00:00:00Z",
};

describe("useAuth", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        window.sessionStorage.clear();
        mocks.onAuthStateChange.mockReturnValue({ data: { subscription: { unsubscribe: vi.fn() } } });
    });

    const seedDraft = () => {
        window.sessionStorage.setItem(
            "interviewnotes.behavioral-v2.practice-draft.v1:session-1:0",
            JSON.stringify({ prompt: "unsent", answer: "unsent", questionKey: "custom" }),
        );
    };
    const draftKeys = () =>
        Array.from({ length: window.sessionStorage.length }, (_, index) => window.sessionStorage.key(index)).filter(
            (key) => key?.startsWith("interviewnotes.behavioral-v2.practice-draft.v1:"),
        );

    it("verifies the current user with a direct token so the auth lock is not held", async () => {
        mocks.getSession.mockResolvedValue({ data: { session: { access_token: "token-1" } }, error: null });
        mocks.getUser.mockResolvedValue({ data: { user: USER }, error: null });

        const { result } = renderHook(() => useAuth());

        await waitFor(() => expect(result.current.loading).toBe(false));
        expect(mocks.getUser).toHaveBeenCalledTimes(1);
        expect(mocks.getUser).toHaveBeenCalledWith("token-1");
        expect(result.current.user).toEqual(USER);
    });

    it("treats a missing session as signed out without a user read", async () => {
        mocks.getSession.mockResolvedValue({ data: { session: null }, error: null });

        const { result } = renderHook(() => useAuth());

        await waitFor(() => expect(result.current.loading).toBe(false));
        expect(mocks.getUser).not.toHaveBeenCalled();
        expect(result.current.user).toBeNull();
    });

    it("treats a rejected user verification as signed out", async () => {
        mocks.getSession.mockResolvedValue({ data: { session: { access_token: "token-1" } }, error: null });
        mocks.getUser.mockResolvedValue({ data: { user: null }, error: new Error("revoked") });

        const { result } = renderHook(() => useAuth());

        await waitFor(() => expect(result.current.loading).toBe(false));
        expect(result.current.user).toBeNull();
    });

    it("clears Behavioral answer drafts when the initial session proves expired", async () => {
        seedDraft();
        mocks.getSession.mockResolvedValue({ data: { session: { access_token: "token-1", user: USER } }, error: null });
        mocks.getUser.mockResolvedValue({ data: { user: null }, error: new Error("expired") });

        const { result } = renderHook(() => useAuth());

        await waitFor(() => expect(result.current.loading).toBe(false));
        expect(result.current.user).toBeNull();
        expect(draftKeys()).toEqual([]);
    });



    it("does not write draft-owner storage when no Behavioral draft exists", async () => {
        mocks.getSession.mockResolvedValue({ data: { session: { access_token: "token-1", user: USER } }, error: null });
        mocks.getUser.mockResolvedValue({ data: { user: USER }, error: null });

        const { result } = renderHook(() => useAuth());

        await waitFor(() => expect(result.current.loading).toBe(false));
        expect(window.sessionStorage.getItem("interviewnotes.behavioral-v2.practice-draft-owner.v1")).toBeNull();
    });

    it("stores the draft owner only when a Behavioral draft is written", async () => {
        mocks.getSession.mockResolvedValue({ data: { session: { access_token: "token-1", user: USER } }, error: null });
        mocks.getUser.mockResolvedValue({ data: { user: USER }, error: null });
        const { result } = renderHook(() => useAuth());
        await waitFor(() => expect(result.current.loading).toBe(false));
        expect(window.sessionStorage.getItem("interviewnotes.behavioral-v2.practice-draft-owner.v1")).toBeNull();

        const { writeAnswerDraft } = await import("@/components/behavioral-v2/practiceDrafts");
        writeAnswerDraft("session-1", 0, { prompt: "prompt", answer: "answer", questionKey: "custom" });

        expect(window.sessionStorage.getItem("interviewnotes.behavioral-v2.practice-draft-owner.v1")).toBe("user-1");
    });

    it("clears an unowned Behavioral draft when an authenticated owner is first observed", async () => {
        seedDraft();
        mocks.getSession.mockResolvedValue({ data: { session: { access_token: "token-1", user: USER } }, error: null });
        mocks.getUser.mockResolvedValue({ data: { user: USER }, error: null });

        const { result } = renderHook(() => useAuth());

        await waitFor(() => expect(result.current.loading).toBe(false));
        expect(draftKeys()).toEqual([]);
        expect(window.sessionStorage.getItem("interviewnotes.behavioral-v2.practice-draft-owner.v1")).toBeNull();
    });

    it("clears Behavioral drafts after an OAuth owner switch across a reload", async () => {
        seedDraft();
        window.sessionStorage.setItem("interviewnotes.behavioral-v2.practice-draft-owner.v1", "user-1");
        mocks.getSession.mockResolvedValue({
            data: { session: { access_token: "token-2", user: { ...USER, id: "user-2" } } },
            error: null,
        });
        mocks.getUser.mockResolvedValue({ data: { user: { ...USER, id: "user-2" } }, error: null });

        const { result } = renderHook(() => useAuth());

        await waitFor(() => expect(result.current.loading).toBe(false));
        expect(draftKeys()).toEqual([]);
        expect(window.sessionStorage.getItem("interviewnotes.behavioral-v2.practice-draft-owner.v1")).toBeNull();
    });


    it("keeps Behavioral drafts through a temporary user verification failure", async () => {
        seedDraft();
        window.sessionStorage.setItem("interviewnotes.behavioral-v2.practice-draft-owner.v1", "user-1");
        mocks.getSession.mockResolvedValue({ data: { session: { access_token: "token-1", user: USER } }, error: null });
        mocks.getUser.mockResolvedValue({
            data: { user: null },
            error: new AuthRetryableFetchError("network unavailable", 0),
        });

        const { result } = renderHook(() => useAuth());

        await waitFor(() => expect(result.current.loading).toBe(false));
        expect(result.current.user).toEqual(USER);
        expect(draftKeys()).toHaveLength(1);
    });

    it("clears Behavioral answer drafts on an auth-state sign-out", async () => {
        let listener: ((event: string, session: unknown) => void) | null = null;
        mocks.onAuthStateChange.mockImplementation((callback) => {
            listener = callback;
            return { data: { subscription: { unsubscribe: vi.fn() } } };
        });
        mocks.getSession.mockResolvedValue({ data: { session: { access_token: "token-1", user: USER } }, error: null });
        mocks.getUser.mockResolvedValue({ data: { user: USER }, error: null });
        const { result } = renderHook(() => useAuth());
        await waitFor(() => expect(result.current.loading).toBe(false));
        seedDraft();

        act(() => listener?.("SIGNED_OUT", null));

        expect(draftKeys()).toEqual([]);
    });

    it("clears AI interview resume state on an auth-state sign-out", async () => {
        let listener: ((event: string, session: unknown) => void) | null = null;
        mocks.onAuthStateChange.mockImplementation((callback) => {
            listener = callback;
            return { data: { subscription: { unsubscribe: vi.fn() } } };
        });
        mocks.getSession.mockResolvedValue({ data: { session: { access_token: "token-1", user: USER } }, error: null });
        mocks.getUser.mockResolvedValue({ data: { user: USER }, error: null });
        const { result } = renderHook(() => useAuth());
        await waitFor(() => expect(result.current.loading).toBe(false));
        window.sessionStorage.setItem("practice-ai-resume:user-1:attempt-1", JSON.stringify({ version: 1, drafts: { frame: "unsent" }, operations: {} }));

        act(() => listener?.("SIGNED_OUT", null));

        expect(window.sessionStorage.getItem("practice-ai-resume:user-1:attempt-1")).toBeNull();
    });

    it("clears Behavioral answer drafts when a different user signs in on the same tab", async () => {
        let listener: ((event: string, session: unknown) => void) | null = null;
        mocks.onAuthStateChange.mockImplementation((callback) => {
            listener = callback;
            return { data: { subscription: { unsubscribe: vi.fn() } } };
        });
        mocks.getSession.mockResolvedValue({ data: { session: { access_token: "token-1", user: USER } }, error: null });
        mocks.getUser.mockResolvedValue({ data: { user: USER }, error: null });
        const { result } = renderHook(() => useAuth());
        await waitFor(() => expect(result.current.loading).toBe(false));
        seedDraft();

        act(() => listener?.("SIGNED_IN", { user: { ...USER, id: "user-2" } }));

        expect(draftKeys()).toEqual([]);
    });

    it("keeps Behavioral answer drafts through a same-owner token refresh", async () => {
        let listener: ((event: string, session: unknown) => void) | null = null;
        mocks.onAuthStateChange.mockImplementation((callback) => {
            listener = callback;
            return { data: { subscription: { unsubscribe: vi.fn() } } };
        });
        mocks.getSession.mockResolvedValue({ data: { session: { access_token: "token-1", user: USER } }, error: null });
        mocks.getUser.mockResolvedValue({ data: { user: USER }, error: null });
        const { result } = renderHook(() => useAuth());
        await waitFor(() => expect(result.current.loading).toBe(false));
        seedDraft();
        window.sessionStorage.setItem("interviewnotes.behavioral-v2.practice-draft-owner.v1", "user-1");

        act(() => listener?.("TOKEN_REFRESHED", { user: USER }));

        expect(draftKeys()).toHaveLength(1);
    });
});
