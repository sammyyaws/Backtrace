import { PRACTICE } from "@/content/home";
import Section from "../Section";
import SectionHeading from "../SectionHeading";
import EngineFeature from "./EngineFeature";

/** Backtesting and the trading journal: practise on history, then review every trade. */
export const BacktestingFeature = () => <EngineFeature content={PRACTICE.backtesting} />;
export const JournalFeature = () => <EngineFeature content={PRACTICE.journal} flip />;

export default function PracticeFeatures() {
  return (
    <Section id="practice" labelledBy="practice-title" className="border-t border-line">
      <SectionHeading
        id="practice-title"
        title="Practise on history. Review every trade."
        description="Test a strategy on past markets with a simulated account, then let your journal show you what is working, what isn't, and why."
      />
      <div className="mt-6 divide-y divide-line">
        <BacktestingFeature />
        <JournalFeature />
      </div>
    </Section>
  );
}
