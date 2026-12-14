import type { Metadata } from "next";
import ContentPage from "@/components/marketing/ContentPage";
import { SITE } from "@/config/site";

export const metadata: Metadata = { title: "Contact", description: `How to reach the ${SITE.name} team.`, alternates: { canonical: "/contact" } };

/** Contact and support. The address comes from config/site.ts; until it is set the page says so. */
export default function ContactPage() {
  const email = SITE.contactEmail;
  return (
    <ContentPage title="Contact" lead="Questions, bug reports and feature ideas are all welcome.">
      <section id="support" className="scroll-mt-24">
        <h2 className="text-xl font-bold tracking-tight [font-stretch:112%]">Support</h2>
        {email ? (
          <p className="mt-3 leading-relaxed text-slate-300">
            Email <a className="text-sky-300 underline underline-offset-4 hover:text-sky-200" href={`mailto:${email}`}>{email}</a>. Include what you were doing, the market and timeframe, and a screenshot if you can.
          </p>
        ) : (
          <p className="mt-3 leading-relaxed text-slate-300">A support address is not available yet. It will be listed here as soon as it is.</p>
        )}
      </section>
    </ContentPage>
  );
}
