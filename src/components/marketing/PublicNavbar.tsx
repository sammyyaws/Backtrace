"use client";

import clsx from "clsx";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { MdClose, MdMenu } from "react-icons/md";
import { NAV_LINKS, SITE } from "@/config/site";
import CTAButton from "./CTAButton";
import Logo from "./Logo";

/**
 * Public navigation bar (Homepage SRS §3): logo, section/page links, Log in and Get started.
 *
 * - Sticky while scrolling.
 * - On the homepage the link of the section in view is marked as current (IntersectionObserver;
 *   no scroll listeners). On other pages the matching page link is marked.
 * - Phones get a menu button that opens the links in a panel (closed by a link, Escape, or the
 *   button), with aria-expanded / aria-controls for screen readers.
 */
export default function PublicNavbar() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [section, setSection] = useState<string | null>(null);

  // Which homepage section is on screen.
  useEffect(() => {
    if (pathname !== "/") return;
    const ids = NAV_LINKS.map((l) => l.section).filter((s): s is string => !!s);
    const els = ids.map((id) => document.getElementById(id)).filter((e): e is HTMLElement => !!e);
    const obs = new IntersectionObserver(
      (entries) => {
        const visible = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible[0]) setSection(visible[0].target.id);
      },
      // A section counts as current while it crosses the band just under the navbar.
      { rootMargin: "-80px 0px -55% 0px" },
    );
    els.forEach((e) => obs.observe(e));
    return () => obs.disconnect();
  }, [pathname]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  const isCurrent = (href: string, s?: string) => (pathname === "/" && s ? section === s : pathname === href);

  const links = NAV_LINKS.map((l) => (
    <Link
      key={l.href}
      href={l.href}
      onClick={() => setOpen(false)}
      aria-current={isCurrent(l.href, l.section) ? (l.section ? "location" : "page") : undefined}
      className={clsx(
        "rounded-sm px-1 py-2 text-[15px] transition-colors hover:text-fg focus-visible:outline-2 focus-visible:outline-sky-400",
        isCurrent(l.href, l.section) ? "text-fg underline decoration-sky-400 decoration-2 underline-offset-[10px]" : "text-muted",
      )}
    >
      {l.label}
    </Link>
  ));

  return (
    <header className="sticky top-0 z-40 border-b border-white/10 bg-[#0b0e14]/85 backdrop-blur supports-[backdrop-filter]:bg-[#0b0e14]/70">
      <nav aria-label="Main" className="mx-auto flex h-16 max-w-6xl items-center gap-6 px-5">
        <Logo />
        <div className="ml-6 hidden items-center gap-6 md:flex">{links}</div>
        <div className="ml-auto hidden items-center gap-2 md:flex">
          <CTAButton href={SITE.routes.login} variant="quiet">Log in</CTAButton>
          <CTAButton href={SITE.routes.register}>Get started</CTAButton>
        </div>
        <button
          type="button"
          className="ml-auto flex h-10 w-10 items-center justify-center rounded-md text-fg hover:bg-white/5 focus-visible:outline-2 focus-visible:outline-sky-400 md:hidden"
          aria-expanded={open}
          aria-controls="mobile-menu"
          aria-label={open ? "Close menu" : "Open menu"}
          onClick={() => setOpen((o) => !o)}
        >
          {open ? <MdClose size={24} /> : <MdMenu size={24} />}
        </button>
      </nav>
      {open && (
        <div id="mobile-menu" className="border-t border-white/10 px-5 pb-6 pt-2 md:hidden">
          <div className="flex flex-col">{links}</div>
          <div className="mt-4 grid grid-cols-2 gap-3">
            <CTAButton href={SITE.routes.login} variant="secondary">Log in</CTAButton>
            <CTAButton href={SITE.routes.register}>Get started</CTAButton>
          </div>
        </div>
      )}
    </header>
  );
}
