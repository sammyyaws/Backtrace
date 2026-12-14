import { ENGINES } from "@/content/home";
import Section from "../Section";
import SectionHeading from "../SectionHeading";
import EngineFeature from "./EngineFeature";

/**
 * Core features (Homepage SRS §6). The named components below are what the SRS component list asks
 * for; each is the shared EngineFeature with its own content, so they stay in one style.
 */
export const ChartingFeature = () => <EngineFeature content={ENGINES.charting} />;
export const DrawingEngineFeature = () => <EngineFeature content={ENGINES.drawing} flip />;
export const IndicatorEngineFeature = () => <EngineFeature content={ENGINES.indicators} />;
export const PriceActionFeature = () => <EngineFeature content={ENGINES.priceAction} flip />;

export default function EngineFeatures() {
  return (
    <Section id="features" labelledBy="features-title" className="border-t border-white/10 bg-[#0d1118]">
      <SectionHeading id="features-title" title="Four engines. One workspace." description="Charts, drawings, indicators and price action share the same chart, the same styles and the same saved workspace." />
      <div className="mt-6 divide-y divide-white/10">
        <ChartingFeature />
        <DrawingEngineFeature />
        <IndicatorEngineFeature />
        <PriceActionFeature />
      </div>
    </Section>
  );
}
