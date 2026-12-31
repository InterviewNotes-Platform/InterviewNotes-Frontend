import type { NextConfig } from "next";
import { compatibilityRedirects } from "./src/lib/legacy-redirects";
import { securityHeaderEntries } from "./src/lib/security/headers";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // Unset everywhere but the e2e suite, which builds a preview next to the production build.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  // Temporary redirects declared here run before rendering and read no data (S6-RTE-1).
  // The host's own `netlify.app` address served a second copy of production; it now redirects to the public origin.
  // An exact host match, so branch deploys and deploy previews are untouched.
  redirects: async () => [
    {
      source: "/:path*",
      has: [{ type: "host" as const, value: "interviewnote-s.netlify.app" }],
      destination: "https://interviewnotes.io/:path*",
      permanent: true,
    },
    {
      source: "/:path*",
      has: [{ type: "host" as const, value: "main--interviewnote-s.netlify.app" }],
      destination: "https://interviewnotes.io/:path*",
      permanent: true,
    },
    ...compatibilityRedirects(),
  ],
  // Practice pages are per learner (P9-R-PRV-06): no shared cache, CDN or browser history cache may keep them. They carry no learner text
  // (the browser fills them from the API), so this is the second lock, not the only one.
  headers: async () => [
    { source: "/:path*", headers: securityHeaderEntries() },
    { source: "/practice/attempts/:path*", headers: [{ key: "Cache-Control", value: "private, no-store" }] },
    { source: "/practice/history", headers: [{ key: "Cache-Control", value: "private, no-store" }] },
    { source: "/progress/drawings", headers: [{ key: "Cache-Control", value: "private, no-store" }] },
    { source: "/progress/drawings/:path*", headers: [{ key: "Cache-Control", value: "private, no-store" }] },
  ],
};

export default nextConfig;
