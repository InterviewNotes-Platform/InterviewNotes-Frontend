import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { proxy } from "./proxy";

const mocks = vi.hoisted(() => ({
    getClaims: vi.fn(),
    getUser: vi.fn(),
    createServerClient: vi.fn(),
}));

vi.mock("@supabase/ssr", () => ({ createServerClient: mocks.createServerClient }));
vi.mock("@/lib/coldStart", () => ({ coldStartGate: vi.fn().mockResolvedValue(null) }));

describe("proxy session verification", () => {
    beforeEach(() => {
        vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://auth.example.test");
        vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "anon");
        mocks.getClaims.mockReset().mockResolvedValue({ data: null, error: null });
        mocks.getUser.mockReset();
        mocks.createServerClient.mockReset().mockReturnValue({ auth: { getClaims: mocks.getClaims, getUser: mocks.getUser } });
    });

    it("verifies the session through claims rather than a per-request user read", async () => {
        await proxy(new NextRequest("http://localhost/prepare"));
        expect(mocks.getClaims).toHaveBeenCalledTimes(1);
        expect(mocks.getUser).not.toHaveBeenCalled();
    });
});
