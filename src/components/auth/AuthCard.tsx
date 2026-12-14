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
    <div className="w-full max-w-[26rem] rounded-xl border border-white/10 bg-[#121722]/95 p-6 shadow-[0_40px_100px_-40px_rgba(0,0,0,0.8)] backdrop-blur sm:p-8">
      <h1 className="text-[1.75rem] font-extrabold leading-tight tracking-tight [font-stretch:118%]">{title}</h1>
      <p className="mt-1.5 text-muted">{description}</p>
      <div className="mt-7">{children}</div>
      <p className="mt-7 border-t border-white/10 pt-5 text-center text-sm text-muted">
        {footer.text}{" "}
        <Link href={footer.href} className="font-semibold text-sky-300 hover:text-sky-200 focus-visible:outline-2 focus-visible:outline-sky-400">
          {footer.linkLabel}
        </Link>
      </p>
    </div>
  );
}
