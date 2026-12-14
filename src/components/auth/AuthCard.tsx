import Link from "next/link";
import type { ReactNode } from "react";

/**
 * Frame for an auth form: title, one-line description, the form, and a footer line that switches
 * between login and registration. Used by both pages so they stay identical in structure.
 */
export default function AuthCard({ title, description, children, footer }: {
  title: string;
  description: string;
  children: ReactNode;
  footer: { text: string; linkLabel: string; href: string };
}) {
  return (
    <div className="w-full max-w-[26rem] rounded-xl border border-line bg-panel/95 p-6 shadow-[0_40px_100px_-40px_var(--color-shadow)] backdrop-blur sm:p-8">
      <h1 className="text-[1.75rem] font-extrabold leading-tight tracking-tight [font-stretch:118%]">{title}</h1>
      <p className="mt-1.5 text-muted">{description}</p>
      <div className="mt-7">{children}</div>
      <p className="mt-7 border-t border-line pt-5 text-center text-sm text-muted">
        {footer.text}{" "}
        <Link href={footer.href} className="font-semibold text-accent hover:text-accent-hover focus-visible:outline-2 focus-visible:outline-accent">
          {footer.linkLabel}
        </Link>
      </p>
    </div>
  );
}
