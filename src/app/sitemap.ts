import type { MetadataRoute } from "next";
import { SITE } from "@/config/site";

/** sitemap.xml for the public pages (Homepage SRS §13 SEO). */
export default function sitemap(): MetadataRoute.Sitemap {
  const pages = ["", "/about", "/contact", "/legal/terms", "/legal/privacy", "/legal/risk-disclaimer", "/login", "/register"];
  return pages.map((p) => ({ url: `${SITE.url}${p}`, changeFrequency: p === "" ? "weekly" : "monthly", priority: p === "" ? 1 : 0.5 }));
}
