import type { Metadata } from "next";
import ContentPage from "@/components/marketing/ContentPage";
import CTAButton from "@/components/marketing/CTAButton";
import { ABOUT } from "@/content/pages";

export const metadata: Metadata = { title: "About", description: ABOUT.lead, alternates: { canonical: "/about" } };

export default function AboutPage() {
  return (
    <ContentPage title={ABOUT.title} lead={ABOUT.lead} blocks={ABOUT.blocks}>
      <div className="flex flex-wrap gap-3">
        <CTAButton href="/register">Get started</CTAButton>
        <CTAButton href="/chart" variant="secondary">Open the chart</CTAButton>
      </div>
    </ContentPage>
  );
}
