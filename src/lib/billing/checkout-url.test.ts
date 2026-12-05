import { describe, expect, it } from "vitest";
import { safeCheckoutUrl } from "./checkout-url";

describe("safeCheckoutUrl", () => {
   it("accepts Stripe's hosted origin, with a path and fragment", () => {
      expect(safeCheckoutUrl("https://checkout.stripe.com/c/pay/cs_test_abc#fidkdWx")).toBe("https://checkout.stripe.com/c/pay/cs_test_abc#fidkdWx");
   });

   it.each([
      "http://checkout.stripe.com/c/pay/x",
      "https://checkout.stripe.com.evil.example/x",
      "https://evil.example/https://checkout.stripe.com/",
      "https://checkout.stripe.com@evil.example/",
      "https://user:pw@checkout.stripe.com/x",
      "https://checkout.stripe.com:8443/x",
      "//checkout.stripe.com/x",
      "/pricing",
      "javascript:alert(1)",
      "data:text/html,x",
      "https://checkout.stripe.com\\@evil.example/",
      "https://checkout.stripe.com/x y",
      "",
      "not a url",
   ])("rejects %j", (value) => {
      expect(safeCheckoutUrl(value)).toBeNull();
   });

   it("rejects anything that is not a string, and an over-long URL", () => {
      for (const value of [null, undefined, 1, {}, ["https://checkout.stripe.com/"]]) expect(safeCheckoutUrl(value)).toBeNull();
      expect(safeCheckoutUrl(`https://checkout.stripe.com/${"a".repeat(5000)}`)).toBeNull();
   });

   it.each([
      "http://127.0.0.1:4100/__test-checkout",
      "http://localhost:4100/pay",
      "http://[::1]:4100/pay",
      "https://localhost/pay",
      "https://api.example.com/pay",
   ])("rejects %j in every environment, whatever the API origin is", (value) => {
      expect(safeCheckoutUrl(value)).toBeNull();
   });

   describe("WS1 local simulator allowance", () => {
      const local = { simulatorOrigin: "http://localhost:8000", pageHost: "localhost" };
      const session = "http://localhost:8000/__billing-simulator/checkout/cs_test_abc123";

      it("accepts the configured simulator's checkout path on a loopback page", () => {
         expect(safeCheckoutUrl(session, local)).toBe(session);
         expect(safeCheckoutUrl("http://127.0.0.1:8000/__billing-simulator/checkout/cs_test_a", { simulatorOrigin: "http://127.0.0.1:8000", pageHost: "127.0.0.1" })).not.toBeNull();
      });

      it("is off without the variable, and the default context in tests carries none", () => {
         expect(safeCheckoutUrl(session)).toBeNull();
         expect(safeCheckoutUrl(session, { simulatorOrigin: null, pageHost: "localhost" })).toBeNull();
      });

      it.each([
         ["a hosted page", { simulatorOrigin: "http://localhost:8000", pageHost: "interviewnotes.example" }],
         ["an https or non-loopback simulator origin", { simulatorOrigin: "https://localhost:8000", pageHost: "localhost" }],
         ["a remote simulator origin", { simulatorOrigin: "http://sim.example:8000", pageHost: "localhost" }],
         ["an origin with a path", { simulatorOrigin: "http://localhost:8000/x", pageHost: "localhost" }],
      ])("is refused on %s", (_, context) => {
         expect(safeCheckoutUrl(session, context)).toBeNull();
      });

      it.each([
         "http://localhost:8001/__billing-simulator/checkout/cs_test_abc",
         "http://localhost:8000/__billing-simulator/checkout/cs_live_abc",
         "http://localhost:8000/__billing-simulator/checkout/cs_test_abc?next=https://evil.example",
         "http://localhost:8000/__billing-simulator/checkout/cs_test_abc#x",
         "http://localhost:8000/me/billing/checkout",
         "http://localhost:8000/__billing-simulator/checkout/cs_test_abc/../../x",
         "http://user@localhost:8000/__billing-simulator/checkout/cs_test_abc",
      ])("rejects %j even with the allowance on", (value) => {
         expect(safeCheckoutUrl(value, local)).toBeNull();
      });
   });
});
