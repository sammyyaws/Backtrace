import type { Metadata } from "next";
import { SITE } from "@/config/site";
import CustomizationFeature from "@/components/marketing/sections/CustomizationFeature";
import EngineFeatures from "@/components/marketing/sections/EngineFeatures";
import FAQSection, { faqJsonLd } from "@/components/marketing/sections/FAQSection";
import FinalCTA from "@/components/marketing/sections/FinalCTA";
import HeroSection from "@/components/marketing/sections/HeroSection";
import HowItWorks from "@/components/marketing/sections/HowItWorks";
import PlatformIntroduction from "@/components/marketing/sections/PlatformIntroduction";
import ProductShowcase from "@/components/marketing/sections/ProductShowcase";
import MarketsSection from "@/components/marketing/sections/MarketsSection";
import PracticeFeatures from "@/components/marketing/sections/PracticeFeatures";
import PropFirmSection from "@/components/marketing/sections/PropFirmSection";
import JsonLd from "@/components/marketing/JsonLd";

/** Public homepage (Homepage SRS). Sections are composed from reusable components; copy lives in content/home.ts. */
export const metadata: Metadata = {
  title: { absolute: `${SITE.name}: charting, backtesting and a trading journal built around your trading style` },
  description: SITE.description,
  alternates: { canonical: "/" },
};

const appJsonLd = {
  "@context": "https://schema.org",
  "@type": "SoftwareApplication",
  name: SITE.name,
  applicationCategory: "FinanceApplication",
  operatingSystem: "Web",
  description: SITE.description,
  url: SITE.url,
  offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
  featureList: ["Charting", "79 drawing tools", "65 indicators", "Backtesting", "Trading journal", "MetaTrader 5 report import"],
};

export default function HomePage() {
  return (
    <>
      <HeroSection />
      <PlatformIntroduction />
      <EngineFeatures />
      <PracticeFeatures />
      <PropFirmSection />
      <MarketsSection />
      <CustomizationFeature />
      <HowItWorks />
      <ProductShowcase />
      <FAQSection />
      <FinalCTA />
      <JsonLd data={appJsonLd} />
      <JsonLd data={faqJsonLd()} />
    </>
  );
}
