import Link from "next/link";
import ChartLibraryCredit from "@/components/brand/ChartLibraryCredit";
import { FOOTER_LINKS, SITE } from "@/config/site";
import Logo from "./Logo";

/**
 * Public footer (Homepage SRS §12): product, company and legal links, social links when there are
 * any (configured in config/site.ts), and the copyright line. External links open safely
 * (rel="noopener noreferrer", SRS §14 security).
 */
export default function PublicFooter() {
  return (
    <footer className="border-t border-white/10 bg-[#090c11]">
      <div className="mx-auto grid max-w-6xl gap-10 px-5 py-14 md:grid-cols-[1.4fr_repeat(3,1fr)]">
        <div>
          <Logo />
          <p className="mt-3 max-w-xs text-sm text-muted">{SITE.tagline}</p>
          {SITE.social.length > 0 && (
            <ul className="mt-5 flex gap-4 text-sm">
              {SITE.social.map((s) => (
                <li key={s.href}>
                  <a href={s.href} target="_blank" rel="noopener noreferrer" className="text-muted hover:text-fg">{s.label}</a>
                </li>
              ))}
            </ul>
          )}
        </div>
        {FOOTER_LINKS.map((group) => (
          <nav key={group.title} aria-label={group.title}>
            <h2 className="text-sm font-semibold">{group.title}</h2>
            <ul className="mt-3 space-y-2 text-sm">
              {group.links.map((l) => (
                <li key={l.href}>
                  <Link href={l.href} className="text-muted hover:text-fg focus-visible:outline-2 focus-visible:outline-sky-400">{l.label}</Link>
                </li>
              ))}
            </ul>
          </nav>
        ))}
      </div>
      <div className="border-t border-white/10">
        <p className="mx-auto max-w-6xl px-5 py-6 text-xs text-muted">
          © <CopyrightYear /> {SITE.name}. Backtrace is an analysis tool and does not provide financial advice.{" "}
          <ChartLibraryCredit className="text-muted hover:text-fg" />.
        </p>
      </div>
    </footer>
  );
}

/** The year is cached with the page (re-rendered when the page is revalidated or rebuilt). */
async function CopyrightYear() {
  "use cache";
  return <>{new Date().getFullYear()}</>;
}
