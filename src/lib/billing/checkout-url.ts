/** The only hosted destination the contract names (payment-spec §6.1). */
const STRIPE_CHECKOUT_ORIGIN = "https://checkout.stripe.com";
const MAX_URL_LENGTH = 4096;
const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1"]);
const SIMULATOR_PATH = /^\/__billing-simulator\/checkout\/cs_test_[A-Za-z0-9]+$/;
const SIMULATOR_PORTAL_PATH = /^\/__billing-simulator\/portal\/bps_test_[A-Za-z0-9]+$/;
const STRIPE_PORTAL_ORIGIN = "https://billing.stripe.com";

export interface CheckoutUrlContext {
   /** The WS1 local billing simulator's origin; absent in every hosted build. */
   simulatorOrigin?: string | null;
   /** The hostname this page is served from. */
   pageHost?: string | null;
}

/**
 * WS1 local-only allowance: `NEXT_PUBLIC_BILLING_SIMULATOR_ORIGIN`, inlined at build time. It counts only when it is an
 * `http` loopback origin and the page itself is served from loopback, so a hosted build ignores it even if it is set.
 */
function localContext(): CheckoutUrlContext {
   return {
      simulatorOrigin: process.env.NEXT_PUBLIC_BILLING_SIMULATOR_ORIGIN ?? null,
      pageHost: typeof window === "undefined" ? null : window.location.hostname,
   };
}

function simulatorOrigin({ simulatorOrigin: origin, pageHost }: CheckoutUrlContext): string | null {
   if (!origin || !pageHost || !LOOPBACK_HOSTS.has(pageHost)) return null;
   let url: URL;
   try {
      url = new URL(origin);
   } catch {
      return null;
   }
   return url.protocol === "http:" && LOOPBACK_HOSTS.has(url.hostname) && url.origin === origin ? url.origin : null;
}

/**
 * A server-provided checkout URL the browser may be sent to, or null. Only Stripe's hosted HTTPS origin qualifies in any
 * hosted environment; on a loopback page, the configured local simulator's checkout path also qualifies.
 */
export function safeCheckoutUrl(value: unknown, context: CheckoutUrlContext = localContext()): string | null {
   return safeHostedUrl(value, STRIPE_CHECKOUT_ORIGIN, SIMULATOR_PATH, context);
}

/** A server-provided Customer Portal URL the browser may be sent to, or null. */
export function safePortalUrl(value: unknown, context: CheckoutUrlContext = localContext()): string | null {
   return safeHostedUrl(value, STRIPE_PORTAL_ORIGIN, SIMULATOR_PORTAL_PATH, context);
}

function safeHostedUrl(value: unknown, stripeOrigin: string, simulatorPath: RegExp, context: CheckoutUrlContext): string | null {
   if (typeof value !== "string" || value.length === 0 || value.length > MAX_URL_LENGTH || /[\s\\]/.test(value)) return null;
   let url: URL;
   try {
      url = new URL(value);
   } catch {
      return null;
   }
   if (url.username || url.password) return null;
   if (url.origin === stripeOrigin) return url.href;
   const simulator = simulatorOrigin(context);
   return simulator !== null && url.origin === simulator && simulatorPath.test(url.pathname) && !url.search && !url.hash
      ? url.href
      : null;
}
