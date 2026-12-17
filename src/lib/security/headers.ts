type HeaderEntry = { key: string; value: string };

type HeaderBearer = { headers: Headers };
type SecurityEnv = Readonly<Record<string, string | undefined>>;

function originOf(value: string | undefined): string | null {
   if (!value) return null;
   try {
      const url = new URL(value);
      if (url.protocol === "https:") return url.origin;
      if (url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) return url.origin;
   } catch {
      return null;
   }
   return null;
}

function unique(values: (string | null)[]): string[] {
   return [...new Set(values.filter((value): value is string => value !== null))];
}

/**
 * First-phase CSP: report-only compatibility measurement, not enforcement. It intentionally names no server-only API origin:
 * browser CSP covers browser connections only, and exposing the server-only catalog origin would violate that boundary.
 */
export function contentSecurityPolicyReportOnly(env: SecurityEnv = process.env): string {
   const connect = unique(["'self'", originOf(env.NEXT_PUBLIC_SUPABASE_URL), originOf(env.NEXT_PUBLIC_API_URL)]).join(" ");
   return [
      "default-src 'self'",
      "script-src 'self' 'unsafe-inline'",
      "style-src 'self' 'unsafe-inline'",
      `connect-src ${connect}`,
      "img-src 'self' data: blob:",
      "font-src 'self' data:",
      "media-src 'self' blob:",
      "worker-src 'self' blob:",
      "manifest-src 'self'",
      "object-src 'none'",
      "frame-src 'none'",
      "base-uri 'self'",
      "frame-ancestors 'none'",
      "form-action 'self' https://checkout.stripe.com https://billing.stripe.com",
   ].join("; ");
}

export function securityHeaderEntries(env?: SecurityEnv): HeaderEntry[] {
   return [
      { key: "Content-Security-Policy-Report-Only", value: contentSecurityPolicyReportOnly(env) },
      { key: "Strict-Transport-Security", value: "max-age=31536000" },
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "X-Frame-Options", value: "DENY" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      {
         key: "Permissions-Policy",
         value: "accelerometer=(), bluetooth=(), camera=(), geolocation=(), gyroscope=(), magnetometer=(), microphone=(), payment=(), usb=()",
      },
   ];
}

export function applySecurityHeaders<T extends HeaderBearer>(response: T): T {
   for (const { key, value } of securityHeaderEntries()) response.headers.set(key, value);
   return response;
}
