import { renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { BillingClient } from "@/lib/billing/client";
import { clearEntitlementCache, writeEntitlementCache, readEntitlementCache } from "@/lib/billing/entitlementCache";
import { usePremiumEntitlement } from "./usePremiumEntitlement";

const mocks = vi.hoisted(() => ({
   auth: { user: null as { email?: string } | null, loading: false },
   getStatus: vi.fn(),
   stableClient: null as unknown,
   nullClient: false,
}));

vi.mock("@/hooks/use-auth", () => ({ useAuth: () => mocks.auth }));
vi.mock("@/lib/billing/useBillingClient", () => ({
   // The real hook memoizes its client; the mock must be equally stable or every render looks like a new client.
   useBillingClient: (_apiUrl: string | null, injected?: BillingClient) => (mocks.nullClient ? null : injected ?? (mocks.stableClient ??= { getStatus: (...args: unknown[]) => mocks.getStatus(...args) })),
}));

const STATUS = { premium: true, source: "stripe", plan: "annual", state: "active", active_until: null, grace_until: null, renews: true, purchase_enabled: true, lifetime_purchase_enabled: false };

beforeEach(() => {
   clearEntitlementCache();
   mocks.auth = { user: null, loading: false };
   mocks.getStatus.mockReset().mockResolvedValue({ status: "ok", data: STATUS });
   mocks.nullClient = false;
});

describe("usePremiumEntitlement", () => {
   it("is signedOut without a user and never asks the server", () => {
      const { result } = renderHook(() => usePremiumEntitlement());
      expect(result.current).toBe("signedOut");
      expect(mocks.getStatus).not.toHaveBeenCalled();
   });

   it("presents as signedOut while auth resolves, so the upsell never disappears for anonymous visitors", () => {
      // The server HTML cannot know the visitor is signed in, and most visitors are not: the upsell must stay put
      // rather than pop in after hydration. Only a known signed-in user with unresolved status sees neither.
      mocks.auth = { user: null, loading: true };
      const { result } = renderHook(() => usePremiumEntitlement());
      expect(result.current).toBe("signedOut");
      expect(mocks.getStatus).not.toHaveBeenCalled();
   });

   it("remembers the resolved entitlement in tab memory keyed by account and does not refetch on a later mount", async () => {
      mocks.auth = { user: { email: "a@b.c" }, loading: false };
      const first = renderHook(() => usePremiumEntitlement());
      await waitFor(() => expect(first.result.current).toBe("premium"));
      expect(readEntitlementCache("a@b.c")).toBe(true);
      first.unmount();
      mocks.getStatus.mockClear();
      const second = renderHook(() => usePremiumEntitlement());
      // A cache hit resolves synchronously with no status request: navigation does not cost one request per page load.
      expect(second.result.current).toBe("premium");
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(mocks.getStatus).not.toHaveBeenCalled();
   });

   it("ignores a cache entry keyed to a different account", async () => {
      writeEntitlementCache("other@x.y", true);
      mocks.getStatus.mockResolvedValue({ status: "ok", data: { ...STATUS, premium: false } });
      mocks.auth = { user: { email: "a@b.c" }, loading: false };
      const { result } = renderHook(() => usePremiumEntitlement());
      expect(result.current).toBe("loading");
      await waitFor(() => expect(result.current).toBe("free"));
      expect(mocks.getStatus).toHaveBeenCalledTimes(1);
   });

   it("three mounted readers and a refreshed user object make one shared request (integrator 8122065970)", async () => {
      mocks.auth = { user: { email: "shared@x.y" }, loading: false };
      let resolveIt: (value: { status: string; data: typeof STATUS }) => void = () => {};
      mocks.getStatus.mockImplementation(() => new Promise((resolve) => { resolveIt = resolve; }));
      const one = renderHook(() => usePremiumEntitlement());
      const two = renderHook(() => usePremiumEntitlement());
      const three = renderHook(() => usePremiumEntitlement());
      // A re-render with a NEW user object for the same account must not start another request either.
      mocks.auth = { user: { email: "shared@x.y" }, loading: false };
      one.rerender();
      two.rerender();
      three.rerender();
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(mocks.getStatus).toHaveBeenCalledTimes(1);
      resolveIt({ status: "ok", data: STATUS });
      await waitFor(() => expect(one.result.current).toBe("premium"));
      await waitFor(() => expect(two.result.current).toBe("premium"));
      await waitFor(() => expect(three.result.current).toBe("premium"));
      expect(mocks.getStatus).toHaveBeenCalledTimes(1);
   });

   it("an account change makes exactly one new request, and the answer never crosses accounts", async () => {
      mocks.auth = { user: { email: "first@x.y" }, loading: false };
      const { result, rerender } = renderHook(() => usePremiumEntitlement());
      await waitFor(() => expect(result.current).toBe("premium"));
      expect(mocks.getStatus).toHaveBeenCalledTimes(1);
      mocks.auth = { user: { email: "second@x.y" }, loading: false };
      rerender();
      await waitFor(() => expect(mocks.getStatus).toHaveBeenCalledTimes(2));
      await waitFor(() => expect(result.current).toBe("premium"));
   });

   it("a late answer never overwrites a fresh cache value that checkout already wrote", async () => {
      mocks.auth = { user: { email: "late@x.y" }, loading: false };
      let resolveIt: (value: { status: string; data: typeof STATUS }) => void = () => {};
      mocks.getStatus.mockImplementation(() => new Promise((resolve) => { resolveIt = resolve; }));
      const { result } = renderHook(() => usePremiumEntitlement());
      await new Promise((resolve) => setTimeout(resolve, 20));
      // The request is in flight when checkout confirmation writes the fresh truth: the account is NOT premium.
      writeEntitlementCache("late@x.y", false);
      // The late answer says premium — it must not replace the newer cache value.
      resolveIt({ status: "ok", data: STATUS });
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(readEntitlementCache("late@x.y")).toBe(false);
      await waitFor(() => expect(result.current).toBe("free"));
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

   it("follows fresh server truth written after checkout confirmation instead of keeping the pre-purchase state", async () => {
      // The shell hook mounts and resolves as free before the purchase; when CheckoutReturn confirms the payment
      // it writes the cache, and the mounted shell must reflect the new entitlement rather than the stale read.
      mocks.getStatus.mockResolvedValue({ status: "ok", data: { ...STATUS, premium: false } });
      mocks.auth = { user: { email: "a@b.c" }, loading: false };
      const { result } = renderHook(() => usePremiumEntitlement());
      await waitFor(() => expect(result.current).toBe("free"));
      writeEntitlementCache("a@b.c", true);
      await waitFor(() => expect(result.current).toBe("premium"));
   });

   it("ignores a cache write keyed to a different account", async () => {
      mocks.getStatus.mockResolvedValue({ status: "ok", data: { ...STATUS, premium: false } });
      mocks.auth = { user: { email: "a@b.c" }, loading: false };
      const { result } = renderHook(() => usePremiumEntitlement());
      await waitFor(() => expect(result.current).toBe("free"));
      writeEntitlementCache("other@x.y", true);
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(result.current).toBe("free");
   });

   it("falls back to the free presentation when the build has no billing client, rather than loading forever", () => {
      mocks.nullClient = true;
      mocks.auth = { user: { email: "a@b.c" }, loading: false };
      const { result } = renderHook(() => usePremiumEntitlement());
      expect(result.current).toBe("free");
      expect(mocks.getStatus).not.toHaveBeenCalled();
   });
});
