import { FINAL_CTA } from "@/content/home";
import CTAButton from "../CTAButton";
import PriceGrid from "../PriceGrid";

/** Final call to action (Homepage SRS §11). Closes the page on the same chart-pane motif as the hero. */
export default function FinalCTA() {
  return (
    <section aria-labelledby="final-title" className="relative isolate overflow-hidden border-t border-white/10">
      <PriceGrid className="-z-10 opacity-70" rows={6} top={64600} lastPriceRow={2} />
      <div className="mx-auto max-w-6xl px-5 py-24 pr-24 sm:py-32">
        <h2 id="final-title" className="max-w-[20ch] text-balance text-3xl font-extrabold leading-[1.08] tracking-tight [font-stretch:122%] sm:text-5xl">
          {FINAL_CTA.headline}
        </h2>
        <p className="mt-5 max-w-[56ch] text-pretty text-lg leading-relaxed text-slate-300">{FINAL_CTA.description}</p>
        <div className="mt-8 flex flex-wrap gap-3">
          <CTAButton href={FINAL_CTA.primary.href} size="lg">{FINAL_CTA.primary.label}</CTAButton>
          <CTAButton href={FINAL_CTA.secondary.href} size="lg" variant="secondary">{FINAL_CTA.secondary.label}</CTAButton>
        </div>
      </div>
    </section>
  );
}
