import type { Metadata } from "next";
import ContentPage from "@/components/marketing/ContentPage";
import { LEGAL_UPDATED, PRIVACY } from "@/content/pages";

export const metadata: Metadata = { title: "Privacy policy", description: "What SaysTicks collects, why, and the choices you have.", alternates: { canonical: "/legal/privacy" } };

export default function PrivacyPage() {
  return <ContentPage title="Privacy policy" lead="What SaysTicks collects, why, and the choices you have." updated={LEGAL_UPDATED} blocks={PRIVACY} />;
}
