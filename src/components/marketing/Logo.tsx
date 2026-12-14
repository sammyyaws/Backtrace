import Link from "next/link";
import clsx from "clsx";
import BrandMark from "@/components/brand/BrandMark";
import { SITE } from "@/config/site";

/** Backtrace logo: the BT mark and the wordmark. Links home (Homepage SRS §3.2). */

export default function Logo({ className, withName = true }: { className?: string; withName?: boolean }) {
  return (
    <Link href={SITE.routes.home} className={clsx("inline-flex items-center gap-2 rounded-sm", className)} aria-label={`${SITE.name} home`}>
      <BrandMark height={22} />
      {withName && <span className="text-lg font-extrabold tracking-tight [font-stretch:115%]">{SITE.name}</span>}
    </Link>
  );
}
