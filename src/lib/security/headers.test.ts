import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { contentSecurityPolicyReportOnly, securityHeaderEntries } from "./headers";

describe("security header contract", () => {
   it("uses report-only CSP and enforced baseline protections", () => {
      const entries = securityHeaderEntries({});
      expect(entries).toContainEqual({ key: "Strict-Transport-Security", value: "max-age=31536000" });
      expect(entries).toContainEqual({ key: "X-Content-Type-Options", value: "nosniff" });
      expect(entries).toContainEqual({ key: "X-Frame-Options", value: "DENY" });
      expect(entries).toContainEqual({ key: "Referrer-Policy", value: "strict-origin-when-cross-origin" });
      expect(entries.find(({ key }) => key === "Permissions-Policy")?.value).toContain("microphone=()");
      expect(entries.find(({ key }) => key === "Permissions-Policy")?.value).toContain("camera=()");
      expect(entries.some(({ key }) => key === "Content-Security-Policy")).toBe(false);
      expect(entries.some(({ key }) => key === "Content-Security-Policy-Report-Only")).toBe(true);
   });

   it("derives exact public browser connection origins without wildcards or server-only API leakage", () => {
      const csp = contentSecurityPolicyReportOnly({
         NEXT_PUBLIC_SUPABASE_URL: "https://project.supabase.co",
         NEXT_PUBLIC_API_URL: "https://api.example.test",
      });
      expect(csp).toContain("connect-src 'self' https://project.supabase.co https://api.example.test");
      expect(csp).not.toContain("*");
      expect(csp).not.toContain("server-only.example.test");
      expect(csp).toContain("object-src 'none'");
      expect(csp).toContain("frame-ancestors 'none'");
      expect(csp).toContain("form-action 'self' https://checkout.stripe.com https://billing.stripe.com");
   });

   it("omits missing or unsafe public origins and permits loopback only for local development", () => {
      const csp = contentSecurityPolicyReportOnly({
         NEXT_PUBLIC_SUPABASE_URL: "not a url",
         NEXT_PUBLIC_API_URL: "http://127.0.0.1:8000",
      });
      expect(csp).toContain("connect-src 'self' http://127.0.0.1:8000");
      expect(csp).not.toContain("not a url");

      const remoteHttp = contentSecurityPolicyReportOnly({ NEXT_PUBLIC_API_URL: "http://api.example.test" });
      expect(remoteHttp).toContain("connect-src 'self'");
      expect(remoteHttp).not.toContain("http://api.example.test");
   });

   it("keeps Netlify backing-store static assets on the same baseline without overriding their immutable cache", () => {
      const netlify = readFileSync(join(process.cwd(), "netlify.toml"), "utf8");
      const staticRule = netlify.match(/\[\[headers\]\]\s+for = "\/_next\/static\/\*"[\s\S]*?(?=\n\[\[|$)/)?.[0] ?? "";
      expect(staticRule).toContain('Strict-Transport-Security = "max-age=31536000"');
      expect(staticRule).toContain('X-Content-Type-Options = "nosniff"');
      expect(staticRule).toContain('X-Frame-Options = "DENY"');
      expect(staticRule).toContain('Referrer-Policy = "strict-origin-when-cross-origin"');
      expect(staticRule).toContain('microphone=()');
      expect(staticRule).not.toContain("Cache-Control");
      expect(staticRule).not.toContain("Content-Security-Policy");
   });

});
