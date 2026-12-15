import type { Metadata } from "next";
import ContentPage from "@/components/marketing/ContentPage";
import { LEGAL_UPDATED, TERMS } from "@/content/pages";

export const metadata: Metadata = { title: "Terms of service", description: "These terms cover your use of SaysTicks.", alternates: { canonical: "/legal/terms" } };

export default function TermsPage() {
  return <ContentPage title="Terms of service" lead="These terms cover your use of SaysTicks." updated={LEGAL_UPDATED} blocks={TERMS} />;
}
