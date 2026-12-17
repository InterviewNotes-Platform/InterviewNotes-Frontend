import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { proxy } from "./proxy";

const mocks = vi.hoisted(() => ({
    getClaims: vi.fn(),
    getUser: vi.fn(),
    createServerClient: vi.fn(),
    coldStartGate: vi.fn(),
}));

vi.mock("@supabase/ssr", () => ({ createServerClient: mocks.createServerClient }));
vi.mock("@/lib/coldStart", () => ({ coldStartGate: mocks.coldStartGate }));

describe("proxy session verification", () => {
    beforeEach(() => {
        vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://auth.example.test");
        vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "anon");
        mocks.coldStartGate.mockReset().mockResolvedValue(null);
        mocks.getClaims.mockReset().mockResolvedValue({ data: null, error: null });
        mocks.getUser.mockReset();
        mocks.createServerClient.mockReset().mockReturnValue({ auth: { getClaims: mocks.getClaims, getUser: mocks.getUser } });
    });

    it("verifies the session through claims rather than a per-request user read", async () => {
        await proxy(new NextRequest("http://localhost/prepare"));
        expect(mocks.getClaims).toHaveBeenCalledTimes(1);
        expect(mocks.getUser).not.toHaveBeenCalled();
    });

    it("applies the security header contract to dynamic responses", async () => {
        const response = await proxy(new NextRequest("http://localhost/prepare"));
        expect(response.headers.get("x-content-type-options")).toBe("nosniff");
        expect(response.headers.get("x-frame-options")).toBe("DENY");
        expect(response.headers.get("referrer-policy")).toBe("strict-origin-when-cross-origin");
        expect(response.headers.get("permissions-policy")).toContain("microphone=()");
        expect(response.headers.get("content-security-policy")).toBeNull();
        expect(response.headers.get("content-security-policy-report-only")).toContain("connect-src 'self' https://auth.example.test");
    });

    it("applies the security header contract to cold-start responses", async () => {
        mocks.coldStartGate.mockResolvedValueOnce(new Response("starting", { status: 503 }));
        const response = await proxy(new NextRequest("http://localhost/lessons/a"));
        expect(response.status).toBe(503);
        expect(response.headers.get("x-frame-options")).toBe("DENY");
        expect(response.headers.get("content-security-policy-report-only")).toContain("object-src 'none'");
    });
});
