import "@fontsource-variable/archivo/standard.css";
import Link from "next/link";
import type { ReactNode } from "react";
import Logo from "@/components/marketing/Logo";
import PriceGrid from "@/components/marketing/PriceGrid";

/**
 * Layout for login and registration: the logo, the form card over the chart-pane backdrop used on
 * the homepage, and a way into the chart without an account (accounts are optional).
 */
export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="public-site dark relative isolate flex min-h-dvh flex-col bg-canvas font-brand text-fg">
      <PriceGrid className="-z-10 opacity-60" rows={14} lastPriceRow={null} />
      <header className="px-5 py-5">
        <Logo />
      </header>
      <main id="main" className="flex flex-1 items-start justify-center px-4 pb-10 pt-4 sm:items-center">
        {children}
      </main>
      <footer className="px-5 pb-6 text-center text-sm text-muted">
        <Link href="/chart" className="underline underline-offset-4 hover:text-fg">Continue to the chart without an account</Link>
      </footer>
    </div>
  );
}
