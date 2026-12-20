import { renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { BillingClient } from "@/lib/billing/client";
import { usePremiumEntitlement } from "./usePremiumEntitlement";

const mocks = vi.hoisted(() => ({
   auth: { user: null as { email?: string } | null, loading: false },
   getStatus: vi.fn(),
   stableClient: null as unknown,
}));

vi.mock("@/hooks/use-auth", () => ({ useAuth: () => mocks.auth }));
vi.mock("@/lib/billing/useBillingClient", () => ({
   // The real hook memoizes its client; the mock must be equally stable or every render looks like a new client.
   useBillingClient: (_apiUrl: string | null, injected?: BillingClient) => injected ?? (mocks.stableClient ??= { getStatus: (...args: unknown[]) => mocks.getStatus(...args) }),
}));

const STATUS = { premium: true, source: "stripe", plan: "annual", state: "active", active_until: null, grace_until: null, renews: true, purchase_enabled: true };

beforeEach(() => {
   mocks.auth = { user: null, loading: false };
   mocks.getStatus.mockReset().mockResolvedValue({ status: "ok", data: STATUS });
});

describe("usePremiumEntitlement", () => {
   it("is signedOut without a user and never asks the server", () => {
      const { result } = renderHook(() => usePremiumEntitlement());
      expect(result.current).toBe("signedOut");
      expect(mocks.getStatus).not.toHaveBeenCalled();
   });

   it("is loading while auth resolves, so the upsell never flashes at a member", () => {
      mocks.auth = { user: null, loading: true };
      const { result } = renderHook(() => usePremiumEntitlement());
      expect(result.current).toBe("loading");
   });

   it("is premium when the server status says premium", async () => {
      mocks.auth = { user: { email: "a@b.c" }, loading: false };
      const { result } = renderHook(() => usePremiumEntitlement());
      expect(result.current).toBe("loading");
      await waitFor(() => expect(result.current).toBe("premium"));
   });

   it("is free when the server status says not premium", async () => {
      mocks.getStatus.mockResolvedValue({ status: "ok", data: { ...STATUS, premium: false } });
      mocks.auth = { user: { email: "a@b.c" }, loading: false };
      const { result } = renderHook(() => usePremiumEntitlement());
      await waitFor(() => expect(result.current).toBe("free"));
   });

   it("falls back to free when the status fetch fails, matching the pre-badge presentation", async () => {
      mocks.getStatus.mockResolvedValue({ status: "error" });
      mocks.auth = { user: { email: "a@b.c" }, loading: false };
      const { result } = renderHook(() => usePremiumEntitlement());
      await waitFor(() => expect(result.current).toBe("free"));
   });

   it("refetches when the signed-in account changes", async () => {
      mocks.auth = { user: { email: "a@b.c" }, loading: false };
      const { result, rerender } = renderHook(() => usePremiumEntitlement());
      await waitFor(() => expect(result.current).toBe("premium"));
      mocks.getStatus.mockResolvedValue({ status: "ok", data: { ...STATUS, premium: false } });
      mocks.auth = { user: { email: "c@d.e" }, loading: false };
      rerender();
      await waitFor(() => expect(result.current).toBe("free"));
      expect(mocks.getStatus).toHaveBeenCalledTimes(2);
   });
});
