import { renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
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
        mocks.onAuthStateChange.mockReturnValue({ data: { subscription: { unsubscribe: vi.fn() } } });
    });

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
});
