import Link from "next/link";
import clsx from "clsx";
import { SITE } from "@/config/site";

/**
 * Backtrace logo: the app icon's mark (one falling and two rising candles over a baseline) and the
 * wordmark. Links home (Homepage SRS §3.2 "logo redirects to the homepage").
 */
export function LogoMark({ size = 24, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden className={className}>
      <line x1="6" y1="9" x2="6" y2="18" stroke="#ef5350" strokeWidth="1.2" />
      <rect x="4.5" y="11" width="3" height="5" rx="0.6" fill="#ef5350" />
      <line x1="12" y1="5" x2="12" y2="15" stroke="#26a69a" strokeWidth="1.2" />
      <rect x="10.5" y="7" width="3" height="6" rx="0.6" fill="#26a69a" />
      <line x1="18" y1="3" x2="18" y2="11" stroke="#26a69a" strokeWidth="1.2" />
      <rect x="16.5" y="4.5" width="3" height="5" rx="0.6" fill="#26a69a" />
      <line x1="3" y1="21" x2="21" y2="21" stroke="#38bdf8" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

export default function Logo({ className, withName = true }: { className?: string; withName?: boolean }) {
  return (
    <Link href={SITE.routes.home} className={clsx("inline-flex items-center gap-2 rounded-sm", className)} aria-label={`${SITE.name} home`}>
      <LogoMark />
      {withName && <span className="text-lg font-extrabold tracking-tight [font-stretch:115%]">{SITE.name}</span>}
    </Link>
  );
}
