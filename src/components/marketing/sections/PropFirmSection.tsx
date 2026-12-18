import { PROP } from "@/content/home";
import { CandleBullet } from "../FeatureCard";
import ProductImage from "../ProductImage";
import Section from "../Section";
import SectionHeading from "../SectionHeading";

/** MetaTrader 5 report import, aimed at prop-firm traders. */
export default function PropFirmSection() {
  return (
    <Section id="prop-firms" labelledBy="prop-title" className="border-t border-line bg-surface" inner="grid items-center gap-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-16">
      <div>
        <p className="text-sm font-semibold uppercase tracking-wider text-accent">MetaTrader 5 import</p>
        <SectionHeading id="prop-title" title={PROP.title} description={PROP.description} className="mt-2" />
        <ul className="mt-6 space-y-2.5">
          {PROP.points.map((p) => (
            <li key={p} className="flex gap-3 text-[15px]">
              <CandleBullet />
              <span>{p}</span>
            </li>
          ))}
        </ul>
      </div>
      <ProductImage shot={PROP.shot} sizes="(min-width: 1024px) 680px, 100vw" />
    </Section>
  );
}
