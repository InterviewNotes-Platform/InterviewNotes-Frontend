import type { MetadataRoute } from "next";
import { SITE_ORIGIN } from "@/lib/seo";

/**
 * Discovery only, never access control. Private pages are not disallowed here: they send `X-Robots-Tag: noindex`
 * (next.config), which a crawler can only obey if it may fetch them.
 */
export default function robots(): MetadataRoute.Robots {
   return {
      rules: { userAgent: "*", allow: "/", disallow: ["/api/", "/auth/"] },
      sitemap: `${SITE_ORIGIN}/sitemap.xml`,
   };
}
