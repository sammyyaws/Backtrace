import { HERO } from "@/content/home";
import CTAButton from "../CTAButton";
import LastPriceTag from "../LastPriceTag";
import PriceGrid from "../PriceGrid";
import HeroProductPreview from "./HeroProductPreview";

/**
 * Hero (Homepage SRS §4). The page's one bold move: the hero is a chart pane. A faint price grid
 * and price scale sit behind, and the headline rests on the dashed "last price" line, whose price
 * tag sits on the scale in the same grid row. Then the real interface.
 */
export default function HeroSection() {
  return (
    <section id="top" data-price-grid-root aria-labelledby="hero-title" className="relative isolate overflow-hidden border-b border-white/10">
      <PriceGrid className="-z-10" rows={20} lastPriceRow={null} />
      <div className="grid grid-cols-[minmax(0,1fr)_5rem] max-sm:grid-cols-[minmax(0,1fr)_3.5rem]">
        {/* Headline row: its bottom border is the last-price line. */}
        <div className="col-start-1 row-start-1 border-b border-dashed border-sky-400/70">
          <div className="mx-auto max-w-6xl px-5 pb-6 pt-16 sm:pt-24">
            <h1 id="hero-title" className="max-w-[16ch] text-balance text-[clamp(2.4rem,6.4vw,5.4rem)] font-extrabold leading-[1.02] tracking-[-0.02em] [font-stretch:125%]">
              {HERO.headline}
            </h1>
          </div>
        </div>
        <div className="col-start-2 row-start-1 self-end" aria-hidden>
          <LastPriceTag />
        </div>

        <div className="col-start-1 row-start-2">
          <div className="mx-auto max-w-6xl px-5 pb-14 pt-8">
            <p className="max-w-[58ch] text-pretty text-lg leading-relaxed text-slate-300 sm:text-xl">{HERO.description}</p>
            <div className="mt-8 flex flex-wrap gap-3">
              <CTAButton href={HERO.primary.href} size="lg">{HERO.primary.label}</CTAButton>
              <CTAButton href={HERO.secondary.href} size="lg" variant="secondary">{HERO.secondary.label}</CTAButton>
            </div>
          </div>
        </div>
      </div>
      <div className="mx-auto max-w-6xl px-5 pb-16 max-sm:pr-[4.75rem] sm:pb-24">
        <HeroProductPreview />
      </div>
    </section>
  );
}
