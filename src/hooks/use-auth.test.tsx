import { renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useAuth } from "./use-auth";

const mocks = vi.hoisted(() => ({
    getClaims: vi.fn(),
    getUser: vi.fn(),
    onAuthStateChange: vi.fn(),
}));

vi.mock("@/lib/supabase/client", () => ({
    createClient: () => ({
        auth: {
            getClaims: mocks.getClaims,
            getUser: mocks.getUser,
            onAuthStateChange: mocks.onAuthStateChange,
        },
    }),
}));

describe("useAuth", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.onAuthStateChange.mockReturnValue({ data: { subscription: { unsubscribe: vi.fn() } } });
    });

    it("uses verified claims for the initial display identity without a user read", async () => {
        mocks.getClaims.mockResolvedValue({
            data: {
                claims: {
                    sub: "user-1",
                    email: "ada@example.com",
                    user_metadata: { full_name: "Ada Lovelace" },
                },
            },
            error: null,
        });

        const { result } = renderHook(() => useAuth());

        await waitFor(() => expect(result.current.loading).toBe(false));
        expect(mocks.getClaims).toHaveBeenCalledTimes(1);
        expect(mocks.getUser).not.toHaveBeenCalled();
        expect(result.current.user).toEqual({
            email: "ada@example.com",
            user_metadata: { full_name: "Ada Lovelace" },
        });
    });

    it("treats absent or malformed claims as signed out", async () => {
        mocks.getClaims.mockResolvedValue({ data: null, error: null });

        const { result } = renderHook(() => useAuth());

        await waitFor(() => expect(result.current.loading).toBe(false));
        expect(result.current.user).toBeNull();
    });
});
