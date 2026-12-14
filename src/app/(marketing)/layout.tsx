import "@fontsource-variable/archivo/standard.css";
import type { ReactNode } from "react";
import PublicFooter from "@/components/marketing/PublicFooter";
import PublicNavbar from "@/components/marketing/PublicNavbar";

/**
 * Layout for the public pages (homepage, about, contact, legal). Dark theme, the brand font, the
 * public navbar and footer, and a skip link for keyboard users (Homepage SRS §14 accessibility).
 */
export default function MarketingLayout({ children }: { children: ReactNode }) {
  return (
    <div className="public-site dark min-h-dvh bg-canvas font-brand text-fg">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded focus:bg-sky-400 focus:px-4 focus:py-2 focus:font-semibold focus:text-[#06131c]">
        Skip to content
      </a>
      <PublicNavbar />
      <main id="main">{children}</main>
      <PublicFooter />
    </div>
  );
}
