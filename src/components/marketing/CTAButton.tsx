import Link from "next/link";
import clsx from "clsx";
import type { ReactNode } from "react";

/**
 * Call-to-action link styled as a button (Homepage SRS §15 "CTAButton").
 * - primary: solid brand colour, the one main action in a section
 * - secondary: outlined, the alternative action
 * - quiet: text only (navigation-level actions such as "Log in")
 * Always a real link (`<a>`), so it works without JavaScript and is crawlable.
 */
export type CTAVariant = "primary" | "secondary" | "quiet";

const STYLES: Record<CTAVariant, string> = {
  primary: "bg-accent text-on-accent hover:bg-accent-hover",
  secondary: "border border-line-strong text-fg hover:border-muted hover:bg-hover",
  quiet: "text-fg hover:text-accent-hover",
};

export default function CTAButton({ href, children, variant = "primary", size = "md", className }: {
  href: string;
  children: ReactNode;
  variant?: CTAVariant;
  size?: "md" | "lg";
  className?: string;
}) {
  return (
    <Link
      href={href}
      className={clsx(
        "inline-flex items-center justify-center rounded-md font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
        size === "lg" ? "h-12 px-6 text-base" : "h-10 px-4 text-sm",
        STYLES[variant],
        className,
      )}
    >
      {children}
    </Link>
  );
}
