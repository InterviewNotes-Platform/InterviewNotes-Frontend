import type { MetadataRoute } from "next";
import { SITE_ORIGIN } from "@/lib/seo";

/**
 * Discovery only, never access control. Private pages are not disallowed here: they send `X-Robots-Tag: noindex`
 * (next.config), which a crawler can only obey if it may fetch them.
 */
// Owner decision, 23 December: model-training crawlers are refused; search and user-requested fetches stay allowed.
const TRAINING_CRAWLERS = ["GPTBot", "ClaudeBot", "Google-Extended", "Applebot-Extended", "CCBot", "meta-externalagent", "Bytespider"];

export default function robots(): MetadataRoute.Robots {
   return {
      rules: [
         { userAgent: "*", allow: "/", disallow: ["/api/", "/auth/"] },
         { userAgent: TRAINING_CRAWLERS, disallow: "/" },
      ],
      sitemap: `${SITE_ORIGIN}/sitemap.xml`,
   };
}
