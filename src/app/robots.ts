import type { MetadataRoute } from "next";
import { SITE } from "@/config/site";

/** robots.txt: public pages are crawlable; the chart workspace is an app, not content. */
export default function robots(): MetadataRoute.Robots {
  return { rules: { userAgent: "*", allow: "/", disallow: ["/chart"] }, sitemap: `${SITE.url}/sitemap.xml` };
}
