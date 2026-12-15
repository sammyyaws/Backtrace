import type { Metadata } from "next";
import ContentPage from "@/components/marketing/ContentPage";
import { LEGAL_UPDATED, RISK } from "@/content/pages";

export const metadata: Metadata = { title: "Risk disclaimer", description: "Please read this before using SaysTicks to inform any trading decision.", alternates: { canonical: "/legal/risk-disclaimer" } };

export default function RiskPage() {
  return <ContentPage title="Risk disclaimer" lead="Please read this before using SaysTicks to inform any trading decision." updated={LEGAL_UPDATED} blocks={RISK} />;
}
